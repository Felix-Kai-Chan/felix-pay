// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {Payment} from "../src/Payment.sol";

/// @notice 把 Payment 部署到 Aevum Testnet。
///
/// 本地模拟（不广播，先看有没有问题）：
///   forge script script/Deploy.s.sol:DeployPayment --rpc-url $AEVUM_RPC_URL
///
/// 真正广播：
///   forge script script/Deploy.s.sol:DeployPayment \
///     --rpc-url $AEVUM_RPC_URL --broadcast --private-key $PRIVATE_KEY
///
/// 部署完请把输出地址写进 docs/testing-deployment.md 和 .env。
contract DeployPayment is Script {
    /// @dev Aevum Testnet 上的 tUSD8（FiatTokenV2_2 代理）
    address internal constant TUSD8 =
        0x456569838f1d43009A91ebA4263147Afd7233483;

    function run() external returns (Payment payment) {
        address tUSD8 = vm.envOr("TUSD8_ADDRESS", TUSD8);

        // 防止在错误的链/错误的环境变量下部署出一个指向 EOA 的空壳合约
        require(
            tUSD8.code.length > 0,
            "DeployPayment: no contract code at tUSD8 address"
        );

        uint256 deployerKey = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerKey);

        console.log("chainId     :", block.chainid);
        console.log("deployer    :", deployer);
        console.log("deployer bal:", deployer.balance);
        console.log("tUSD8       :", tUSD8);

        vm.startBroadcast(deployerKey);
        payment = new Payment(tUSD8);
        vm.stopBroadcast();

        console.log("Payment     :", address(payment));
        console.log("MAX_BATCH   :", payment.MAX_BATCH());
        console.log("token       :", address(payment.token()));
        // 前端签名时用的 nonce 派生值，可作为联调对照
        console.log(
            "invoiceNonce(bytes32(0)):",
            uint256(payment.invoiceNonce(bytes32(0)))
        );
    }
}
