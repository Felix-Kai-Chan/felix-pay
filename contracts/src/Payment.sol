// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface ITUSD8 {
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
    ) external;
}

/// @title Payment
/// @notice tUSD8 收付款批次入口：中继 payer 的 EIP-3009 授权，资金由 payer 直转 merchant。
/// @dev 安全模型：
///      1. merchant 与 value 都由 payer 的签名覆盖（to = merchant），中继者无法改道。
///      2. nonce 由 invoiceId 派生，发票号进入签名原文。
///      3. 批量逐项 try/catch：单笔失败只发 PaymentFailed，不影响同批其他订单。
///      本合约不托管资金、不存订单、无权限控制、无暂停开关。
contract Payment {
    struct Order {
        address payer;
        address merchant;
        uint256 value;
        uint256 validAfter;
        uint256 validBefore;
        bytes32 nonce;
        uint8 v;
        bytes32 r;
        bytes32 s;
        bytes32 paymentId;
        bytes32 invoiceId;
    }

    /// @notice 单批上限，防止 calldata / gas 爆破。
    uint256 public constant MAX_BATCH = 100;

    /// @notice tUSD8 合约地址，部署后不可变。
    ITUSD8 public immutable token;

    event PaymentSettled(
        bytes32 indexed paymentId,
        bytes32 indexed invoiceId,
        address indexed payer,
        address merchant,
        uint256 value
    );

    /// @dev 失败也必须落事件，否则 indexer 无法区分「这笔失败了」和「这笔没进批次」。
    event PaymentFailed(
        bytes32 indexed paymentId,
        bytes32 indexed invoiceId,
        address indexed payer,
        string reason
    );

    event BatchExecuted(
        bytes32 indexed batchId,
        uint256 total,
        uint256 succeeded
    );

    error InvalidBatchSize(uint256 size);
    error NonceNotBoundToInvoice(bytes32 invoiceId);

    constructor(address tUSD8) {
        token = ITUSD8(tUSD8);
    }

    /// @notice 由 invoiceId 派生 EIP-3009 nonce。付款方签名时必须使用这个值。
    /// @dev 混入本合约地址做域隔离，避免与其他协议在同一 tUSD8 上发生 nonce 碰撞。
    function invoiceNonce(bytes32 invoiceId) public view returns (bytes32) {
        return keccak256(abi.encode(address(this), invoiceId));
    }

    /// @notice 单笔支付，失败即 revert（用于「立即支付」直连路径）。
    function pay(Order calldata order) external {
        if (order.nonce != invoiceNonce(order.invoiceId)) {
            revert NonceNotBoundToInvoice(order.invoiceId);
        }

        token.transferWithAuthorization(
            order.payer,
            order.merchant,
            order.value,
            order.validAfter,
            order.validBefore,
            order.nonce,
            order.v,
            order.r,
            order.s
        );

        emit PaymentSettled(
            order.paymentId,
            order.invoiceId,
            order.payer,
            order.merchant,
            order.value
        );
    }

    /// @notice 批量支付。任何地址都可调用（relayer / 后端热钱包）。
    /// @return succeeded 成功结算的笔数。
    function payBatch(
        bytes32 batchId,
        Order[] calldata orders
    ) external returns (uint256 succeeded) {
        uint256 total = orders.length;
        if (total == 0 || total > MAX_BATCH) revert InvalidBatchSize(total);

        for (uint256 i; i < total; ++i) {
            Order calldata order = orders[i];

            if (order.nonce != invoiceNonce(order.invoiceId)) {
                emit PaymentFailed(
                    order.paymentId,
                    order.invoiceId,
                    order.payer,
                    "nonce not bound to invoiceId"
                );
                continue;
            }

            try
                token.transferWithAuthorization(
                    order.payer,
                    order.merchant,
                    order.value,
                    order.validAfter,
                    order.validBefore,
                    order.nonce,
                    order.v,
                    order.r,
                    order.s
                )
            {
                emit PaymentSettled(
                    order.paymentId,
                    order.invoiceId,
                    order.payer,
                    order.merchant,
                    order.value
                );
                unchecked {
                    ++succeeded;
                }
            } catch Error(string memory reason) {
                emit PaymentFailed(
                    order.paymentId,
                    order.invoiceId,
                    order.payer,
                    reason
                );
            } catch {
                emit PaymentFailed(
                    order.paymentId,
                    order.invoiceId,
                    order.payer,
                    "transfer reverted"
                );
            }
        }

        emit BatchExecuted(batchId, total, succeeded);
    }
}
