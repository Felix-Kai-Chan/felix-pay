// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {Payment} from "../src/Payment.sol";

interface IERC20Balance {
    function balanceOf(address account) external view returns (uint256);
}

interface IFiatTokenDomain {
    function DOMAIN_SEPARATOR() external view returns (bytes32);
}

/// @notice 链上冒烟测试：用真实 tUSD8 跑一笔 pay()，验证「EIP-712 域分隔符 + 签名」与链上合约真实兼容。
///
/// 为什么必须有这一步：单测里的 mock 只证明了我们自己拼的 EIP-712 结构自洽，
/// 并没有证明它和真实 tUSD8 的 name / version / verifyingContract 一致。
/// 这一步没过之前，不要开始接前端和 indexer。
///
/// 关键点：直接读取链上 token 的 DOMAIN_SEPARATOR()，不去猜 name/version。
///
/// 用法：
///   PAYMENT_ADDRESS=0x... PAYEE=0x... INVOICE_ID=0x...(32 字节) AMOUNT=1000000 \
///   forge script script/SmokePay.s.sol:SmokePay --rpc-url aevum --broadcast
///
/// 私钥从环境变量读：
///   PAYER_PRIVATE_KEY   付款人，负责签名（缺省时用 PRIVATE_KEY）
///   RELAYER_PRIVATE_KEY 广播者，负责付 gas（缺省时用付款人私钥）
///   传 RELAYER_PRIVATE_KEY 即可验证「relayer 代付」：pay() 无需许可，谁广播都一样。
contract SmokePay is Script {
    bytes32 internal constant TRANSFER_WITH_AUTHORIZATION_TYPEHASH =
        keccak256(
            "TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
        );

    /// @dev 把所有上下文塞进一个 memory 结构体，规避 stack-too-deep。
    struct Ctx {
        Payment payment;
        address token;
        address payer;
        address payee;
        uint256 value;
        Payment.Order order;
        uint256 payerBefore;
        uint256 payeeBefore;
    }

    function run() external {
        Ctx memory c;

        c.payment = Payment(vm.envAddress("PAYMENT_ADDRESS"));
        c.token = address(c.payment.token());
        c.payee = vm.envAddress("PAYEE");
        c.value = vm.envUint("AMOUNT");

        bytes32 invoiceId = vm.envBytes32("INVOICE_ID");
        uint256 payerKey = vm.envOr(
            "PAYER_PRIVATE_KEY",
            vm.envUint("PRIVATE_KEY")
        );
        c.payer = vm.addr(payerKey);

        c.order = _buildOrder(c.payment, payerKey, c.payer, c.payee, c.value, invoiceId);
        c.payerBefore = IERC20Balance(c.token).balanceOf(c.payer);
        c.payeeBefore = IERC20Balance(c.token).balanceOf(c.payee);

        _log(c);
        require(
            c.payerBefore >= c.value,
            "SmokePay: payer has insufficient tUSD8 balance"
        );

        // 广播者可与付款人不同，用来验证 relayer 代付。
        uint256 broadcastKey = vm.envOr("RELAYER_PRIVATE_KEY", payerKey);

        vm.startBroadcast(broadcastKey);
        c.payment.pay(c.order);
        vm.stopBroadcast();

        _assertSettled(c);
    }

    function _buildOrder(
        Payment payment,
        uint256 payerKey,
        address payer,
        address payee,
        uint256 value,
        bytes32 invoiceId
    ) internal view returns (Payment.Order memory order) {
        order.payer = payer;
        order.merchant = payee;
        order.value = value;
        order.validAfter = block.timestamp - 1;
        order.validBefore = block.timestamp + 1 hours;
        order.invoiceId = invoiceId;
        order.nonce = payment.invoiceNonce(invoiceId);
        order.paymentId = keccak256(abi.encode(invoiceId, uint256(1)));

        (order.v, order.r, order.s) = vm.sign(
            payerKey,
            _digest(
                address(payment.token()),
                payer,
                payee,
                order.value,
                order.validAfter,
                order.validBefore,
                order.nonce
            )
        );
    }

    /// @dev 用链上 token 的 DOMAIN_SEPARATOR 拼摘要，避免猜测 name/version。
    function _digest(
        address token,
        address payer,
        address payee,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce
    ) internal view returns (bytes32) {
        return
            keccak256(
                abi.encodePacked(
                    "\x19\x01",
                    IFiatTokenDomain(token).DOMAIN_SEPARATOR(),
                    keccak256(
                        abi.encode(
                            TRANSFER_WITH_AUTHORIZATION_TYPEHASH,
                            payer,
                            payee,
                            value,
                            validAfter,
                            validBefore,
                            nonce
                        )
                    )
                )
            );
    }

    function _log(Ctx memory c) internal pure {
        console.log("payment     :", address(c.payment));
        console.log("tUSD8       :", c.token);
        console.log("payer       :", c.payer);
        console.log("payee       :", c.payee);
        console.log("value       :", c.value);
        console.log("payerBefore :", c.payerBefore);
        console.log("payeeBefore :", c.payeeBefore);
    }

    function _assertSettled(Ctx memory c) internal view {
        uint256 payerAfter = IERC20Balance(c.token).balanceOf(c.payer);
        uint256 payeeAfter = IERC20Balance(c.token).balanceOf(c.payee);

        console.log("payerAfter  :", payerAfter);
        console.log("payeeAfter  :", payeeAfter);

        require(
            payerAfter == c.payerBefore - c.value,
            "SmokePay: payer balance did not decrease as expected"
        );
        require(
            payeeAfter == c.payeeBefore + c.value,
            "SmokePay: payee balance did not increase as expected"
        );

        console.log("SMOKE OK: signature verified by real token, funds moved");
    }
}
