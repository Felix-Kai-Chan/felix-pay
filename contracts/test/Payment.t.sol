// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, Vm} from "forge-std/Test.sol";
import {Payment} from "../src/Payment.sol";

/// @dev 最小 tUSD8 替身：只实现 EIP-3009 的 transferWithAuthorization。
///      签名校验是真的（EIP-712 + ecrecover），类型哈希严格按 FiatTokenV2_2 构造，
///      因此能真正验证「merchant 必须被签名覆盖」这条安全属性。
contract MockTUSD8 {
    bytes32 internal constant EIP712_DOMAIN_TYPEHASH =
        keccak256(
            "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
        );

    bytes32 public constant TRANSFER_WITH_AUTHORIZATION_TYPEHASH =
        keccak256(
            "TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
        );

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(bytes32 => bool)) public authorizationState;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event AuthorizationUsed(address indexed authorizer, bytes32 indexed nonce);

    function DOMAIN_SEPARATOR() public view returns (bytes32) {
        return
            keccak256(
                abi.encode(
                    EIP712_DOMAIN_TYPEHASH,
                    keccak256(bytes("tUSD8")),
                    keccak256(bytes("2")),
                    block.chainid,
                    address(this)
                )
            );
    }

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
    }

    function transferWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external {
        require(
            block.timestamp > validAfter,
            "FiatTokenV2: authorization is not yet valid"
        );
        require(
            block.timestamp < validBefore,
            "FiatTokenV2: authorization is expired"
        );
        require(
            !authorizationState[from][nonce],
            "FiatTokenV2: authorization is used or canceled"
        );
        require(
            ecrecover(
                hashTransferAuthorization(
                    from,
                    to,
                    value,
                    validAfter,
                    validBefore,
                    nonce
                ),
                v,
                r,
                s
            ) == from,
            "FiatTokenV2: invalid signature"
        );

        authorizationState[from][nonce] = true;
        emit AuthorizationUsed(from, nonce);
        _move(from, to, value);
    }

    /// @dev 供测试侧构造待签摘要，避免在测试里重复一遍 EIP-712 拼装逻辑。
    function hashTransferAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce
    ) public view returns (bytes32) {
        return
            keccak256(
                abi.encodePacked(
                    "\x19\x01",
                    DOMAIN_SEPARATOR(),
                    keccak256(
                        abi.encode(
                            TRANSFER_WITH_AUTHORIZATION_TYPEHASH,
                            from,
                            to,
                            value,
                            validAfter,
                            validBefore,
                            nonce
                        )
                    )
                )
            );
    }

    function _move(address from, address to, uint256 value) internal {
        require(
            balanceOf[from] >= value,
            "FiatToken: transfer amount exceeds balance"
        );
        balanceOf[from] -= value;
        balanceOf[to] += value;
        emit Transfer(from, to, value);
    }
}

contract PaymentTest is Test {
    Payment internal payment;
    MockTUSD8 internal token;

    uint256 internal pkA = 0xA11CE;
    uint256 internal pkB = 0xB0B;
    uint256 internal pkC = 0xC0FFEE;

    address internal payerA;
    address internal payerB;
    address internal payerC;

    address internal merchant = makeAddr("merchant");
    address internal merchantB = makeAddr("merchant-b");
    address internal attacker = makeAddr("attacker");

    /// 1 tUSD8，tUSD8 为 6 位精度
    uint256 internal constant VALUE = 1e6;
    uint256 internal constant NOW = 1_700_000_000;

    bytes32 internal constant PAYMENT_SETTLED_TOPIC =
        keccak256("PaymentSettled(bytes32,bytes32,address,address,uint256)");
    bytes32 internal constant PAYMENT_FAILED_TOPIC =
        keccak256("PaymentFailed(bytes32,bytes32,address,string)");
    bytes32 internal constant BATCH_EXECUTED_TOPIC =
        keccak256("BatchExecuted(bytes32,uint256,uint256)");

    function setUp() public {
        vm.warp(NOW);
        payerA = vm.addr(pkA);
        payerB = vm.addr(pkB);
        payerC = vm.addr(pkC);

        token = new MockTUSD8();
        payment = new Payment(address(token));

        token.mint(payerA, 10 * VALUE);
        token.mint(payerC, 10 * VALUE);
        // payerB 故意不留余额，用于制造「余额不足」的失败项
    }

    // ---------------------------------------------------------------- 单笔

    function test_pay_settlesAndEmitsPayment() public {
        Payment.Order memory order = _order(
            pkA,
            merchant,
            keccak256("inv-1")
        );

        vm.recordLogs();
        payment.pay(order);
        Vm.Log[] memory logs = _contractLogs();

        assertEq(token.balanceOf(payerA), 9 * VALUE, "payer balance");
        assertEq(token.balanceOf(merchant), VALUE, "merchant balance");
        assertEq(
            token.balanceOf(address(payment)),
            0,
            "contract must not hold funds"
        );
        assertEq(_count(logs, PAYMENT_SETTLED_TOPIC), 1);
        _assertPayment(logs, order);
    }

    function test_pay_revertsWhenNonceNotBoundToInvoice() public {
        Payment.Order memory order = _order(
            pkA,
            merchant,
            keccak256("inv-1")
        );
        order.nonce = keccak256("rogue-nonce");

        vm.expectRevert(
            abi.encodeWithSelector(
                Payment.NonceNotBoundToInvoice.selector,
                order.invoiceId
            )
        );
        payment.pay(order);
    }

    // ---------------------------------------------------------------- 批量

    function test_payBatch_settlesAllOrdersInOneTransaction() public {
        Payment.Order[] memory orders = new Payment.Order[](3);
        orders[0] = _order(pkA, merchant, keccak256("inv-1"));
        orders[1] = _order(pkC, merchant, keccak256("inv-2"));
        orders[2] = _order(pkA, merchantB, keccak256("inv-3"));

        bytes32 batchId = keccak256("batch-1");

        vm.recordLogs();
        uint256 succeeded = payment.payBatch(batchId, orders);
        Vm.Log[] memory logs = _contractLogs();

        assertEq(succeeded, 3, "succeeded");
        assertEq(token.balanceOf(payerA), 8 * VALUE, "payerA");
        assertEq(token.balanceOf(payerC), 9 * VALUE, "payerC");
        assertEq(token.balanceOf(merchant), 2 * VALUE, "merchant");
        assertEq(token.balanceOf(merchantB), VALUE, "merchantB");
        assertEq(token.balanceOf(address(payment)), 0, "contract");

        assertEq(_count(logs, PAYMENT_SETTLED_TOPIC), 3);
        assertEq(_count(logs, PAYMENT_FAILED_TOPIC), 0);
        _assertBatchExecuted(logs, batchId, 3, 3);
    }

    function test_payBatch_isolatesFailuresWithoutRevertingBatch() public {
        Payment.Order[] memory orders = new Payment.Order[](3);
        orders[0] = _order(pkA, merchant, keccak256("inv-ok"));
        orders[1] = _order(pkB, merchant, keccak256("inv-unfunded"));
        orders[2] = _build(
            pkC,
            merchant,
            VALUE,
            keccak256("inv-expired"),
            NOW - 3,
            NOW - 2
        );

        bytes32 batchId = keccak256("batch-2");

        vm.recordLogs();
        uint256 succeeded = payment.payBatch(batchId, orders);
        Vm.Log[] memory logs = _contractLogs();

        assertEq(succeeded, 1, "only the good order settles");
        assertEq(token.balanceOf(merchant), VALUE, "merchant");
        assertEq(token.balanceOf(payerA), 9 * VALUE, "payerA charged");
        assertEq(token.balanceOf(payerC), 10 * VALUE, "payerC untouched");

        assertEq(_count(logs, PAYMENT_SETTLED_TOPIC), 1);
        assertEq(_count(logs, PAYMENT_FAILED_TOPIC), 2);
        _assertBatchExecuted(logs, batchId, 3, 1);

        string[] memory reasons = _failureReasons(logs);
        assertEq(reasons[0], "FiatToken: transfer amount exceeds balance");
        assertEq(reasons[1], "FiatTokenV2: authorization is expired");
    }

    function test_payBatch_marksUnboundNonceAsFailureNotRevert() public {
        Payment.Order memory order = _order(
            pkA,
            merchant,
            keccak256("inv-x")
        );
        order.nonce = keccak256("rogue-nonce");

        Payment.Order[] memory orders = new Payment.Order[](1);
        orders[0] = order;

        vm.recordLogs();
        uint256 succeeded = payment.payBatch(keccak256("batch-3"), orders);
        Vm.Log[] memory logs = _contractLogs();

        assertEq(succeeded, 0);
        assertEq(token.balanceOf(merchant), 0);
        assertEq(_count(logs, PAYMENT_FAILED_TOPIC), 1);

        string[] memory reasons = _failureReasons(logs);
        assertEq(reasons[0], "nonce not bound to invoiceId");
    }

    function test_payBatch_secondUseOfSameNonceFailsWithinBatch() public {
        Payment.Order memory order = _order(
            pkA,
            merchant,
            keccak256("inv-dup")
        );

        Payment.Order[] memory orders = new Payment.Order[](2);
        orders[0] = order;
        orders[1] = order;

        vm.recordLogs();
        uint256 succeeded = payment.payBatch(keccak256("batch-dup"), orders);
        Vm.Log[] memory logs = _contractLogs();

        assertEq(succeeded, 1, "replay is isolated");
        assertEq(token.balanceOf(merchant), VALUE);
        assertEq(_count(logs, PAYMENT_SETTLED_TOPIC), 1);
        assertEq(_count(logs, PAYMENT_FAILED_TOPIC), 1);
    }

    function test_payBatch_revertsOnEmptyBatch() public {
        Payment.Order[] memory orders = new Payment.Order[](0);

        vm.expectRevert(
            abi.encodeWithSelector(Payment.InvalidBatchSize.selector, 0)
        );
        payment.payBatch(keccak256("batch-empty"), orders);
    }

    function test_payBatch_revertsAboveMaxBatch() public {
        Payment.Order[] memory orders = new Payment.Order[](
            payment.MAX_BATCH() + 1
        );

        vm.expectRevert(
            abi.encodeWithSelector(
                Payment.InvalidBatchSize.selector,
                payment.MAX_BATCH() + 1
            )
        );
        payment.payBatch(keccak256("batch-huge"), orders);
    }

    // ------------------------------------------------- P0 回归：改道与旧形态

    function test_pay_cannotRedirectSignatureToAnotherPayee() public {
        // 攻击者拿一份「to = attacker」的合法签名，中继时改道给 merchant
        Payment.Order memory order = _order(
            pkA,
            attacker,
            keccak256("inv-p0")
        );
        order.merchant = merchant;

        vm.expectRevert("FiatTokenV2: invalid signature");
        payment.pay(order);

        assertEq(token.balanceOf(attacker), 0);
        assertEq(token.balanceOf(merchant), 0);
    }

    function test_pay_rejectsSignatureThatNamesTheContractItself() public {
        // 旧形态（to = Payment 合约）的签名不能再被重定向给任意 payee
        Payment.Order memory order = _order(
            pkA,
            address(payment),
            keccak256("inv-p0b")
        );
        order.merchant = attacker;

        vm.expectRevert("FiatTokenV2: invalid signature");
        payment.pay(order);

        assertEq(token.balanceOf(attacker), 0);
    }

    // ---------------------------------------------------------------- 工具

    function _order(
        uint256 pk,
        address payee,
        bytes32 invoiceId
    ) internal view returns (Payment.Order memory) {
        return _build(pk, payee, VALUE, invoiceId, NOW - 1, NOW + 1 hours);
    }

    function _build(
        uint256 pk,
        address payee,
        uint256 value,
        bytes32 invoiceId,
        uint256 validAfter,
        uint256 validBefore
    ) internal view returns (Payment.Order memory order) {
        order.payer = vm.addr(pk);
        order.merchant = payee;
        order.value = value;
        order.validAfter = validAfter;
        order.validBefore = validBefore;
        order.invoiceId = invoiceId;
        order.paymentId = keccak256(abi.encode(invoiceId, uint256(1)));
        order.nonce = payment.invoiceNonce(invoiceId);

        (order.v, order.r, order.s) = vm.sign(
            pk,
            token.hashTransferAuthorization(
                order.payer,
                order.merchant,
                value,
                validAfter,
                validBefore,
                order.nonce
            )
        );
    }

    function _contractLogs() internal view returns (Vm.Log[] memory filtered) {
        Vm.Log[] memory all = vm.getRecordedLogs();

        uint256 n;
        for (uint256 i; i < all.length; ++i) {
            if (all[i].emitter == address(payment)) ++n;
        }

        filtered = new Vm.Log[](n);
        uint256 j;
        for (uint256 i; i < all.length; ++i) {
            if (all[i].emitter == address(payment)) filtered[j++] = all[i];
        }
    }

    function _count(
        Vm.Log[] memory logs,
        bytes32 topic
    ) internal pure returns (uint256 count) {
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] == topic) ++count;
        }
    }

    function _failureReasons(
        Vm.Log[] memory logs
    ) internal pure returns (string[] memory reasons) {
        reasons = new string[](_count(logs, PAYMENT_FAILED_TOPIC));

        uint256 j;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] != PAYMENT_FAILED_TOPIC) continue;
            reasons[j++] = abi.decode(logs[i].data, (string));
        }
    }

    function _assertPayment(
        Vm.Log[] memory logs,
        Payment.Order memory order
    ) internal pure {
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] != PAYMENT_SETTLED_TOPIC) continue;

            assertEq(logs[i].topics[1], order.paymentId, "paymentId");
            assertEq(logs[i].topics[2], order.invoiceId, "invoiceId");
            assertEq(
                address(uint160(uint256(logs[i].topics[3]))),
                order.payer,
                "payer"
            );

            (address emittedMerchant, uint256 emittedValue) = abi.decode(
                logs[i].data,
                (address, uint256)
            );
            assertEq(emittedMerchant, order.merchant, "merchant");
            assertEq(emittedValue, order.value, "value");
            return;
        }

        revert("Payment event was not emitted");
    }

    function _assertBatchExecuted(
        Vm.Log[] memory logs,
        bytes32 batchId,
        uint256 total,
        uint256 expectedSucceeded
    ) internal pure {
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] != BATCH_EXECUTED_TOPIC) continue;

            assertEq(logs[i].topics[1], batchId, "batchId");

            (uint256 emittedTotal, uint256 emittedSucceeded) = abi.decode(
                logs[i].data,
                (uint256, uint256)
            );
            assertEq(emittedTotal, total, "total");
            assertEq(emittedSucceeded, expectedSucceeded, "succeeded");
            return;
        }

        revert("BatchExecuted event was not emitted");
    }
}
