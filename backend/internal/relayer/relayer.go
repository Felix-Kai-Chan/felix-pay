// SPDX-License-Identifier: MIT
// Package relayer 接收前端签名的支付订单，组装 payBatch 并用热钱包广播到链上。
package relayer

import (
	"context"
	"crypto/ecdsa"
	"fmt"
	"log/slog"
	"math/big"
	"os"
	"strings"
	"sync"

	ethereum "github.com/ethereum/go-ethereum"
	"github.com/ethereum/go-ethereum/accounts/abi"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/core/types"
	"github.com/ethereum/go-ethereum/crypto"
	"github.com/ethereum/go-ethereum/ethclient"
)

// Order 是与 Solidity Payment.Order 字段顺序严格一致的订单结构。
type Order struct {
	Payer       common.Address
	Merchant    common.Address
	Value       *big.Int
	ValidAfter  *big.Int
	ValidBefore *big.Int
	Nonce       common.Hash
	V           uint8
	R           common.Hash
	S           common.Hash
	PaymentId  common.Hash
	InvoiceId  common.Hash
}

// RelayRequest 是前端提交的批量支付请求。
type RelayRequest struct {
	BatchID string      `json:"batchId"`
	Orders  []OrderJSON `json:"orders"`
}

// OrderJSON 是前端可 JSON 序列化的订单。
type OrderJSON struct {
	Payer       string `json:"payer"`
	Merchant    string `json:"merchant"`
	Value       string `json:"value"`
	ValidAfter  string `json:"validAfter"`
	ValidBefore string `json:"validBefore"`
	Nonce       string `json:"nonce"`
	V           uint8  `json:"v"`
	R           string `json:"r"`
	S           string `json:"s"`
	PaymentID   string `json:"paymentId"`
	InvoiceID   string `json:"invoiceId"`
}

// RelayResponse 是 relayer 返回给前端的响应。
type RelayResponse struct {
	TxHash string `json:"txHash"`
	Status string `json:"status"`
}

// MaxBatchSize 与合约 MAX_BATCH 保持一致。
const MaxBatchSize = 100

// payBatch ABI（与合约一致）。
const payBatchABI = `[
	{"type":"function","name":"payBatch","inputs":[
		{"name":"batchId","type":"bytes32","internalType":"bytes32"},
		{"name":"orders","type":"tuple[]","internalType":"struct Payment.Order[]","components":[
			{"name":"payer","type":"address","internalType":"address"},
			{"name":"merchant","type":"address","internalType":"address"},
			{"name":"value","type":"uint256","internalType":"uint256"},
			{"name":"validAfter","type":"uint256","internalType":"uint256"},
			{"name":"validBefore","type":"uint256","internalType":"uint256"},
			{"name":"nonce","type":"bytes32","internalType":"bytes32"},
			{"name":"v","type":"uint8","internalType":"uint8"},
			{"name":"r","type":"bytes32","internalType":"bytes32"},
			{"name":"s","type":"bytes32","internalType":"bytes32"},
			{"name":"paymentId","type":"bytes32","internalType":"bytes32"},
			{"name":"invoiceId","type":"bytes32","internalType":"bytes32"}
		]}
	],"outputs":[{"name":"","type":"uint256","internalType":"uint256"}],"stateMutability":"nonpayable"}
]`

var (
	paymentABI  abi.ABI
	payBatchSig common.Hash
)

func init() {
	var err error
	paymentABI, err = abi.JSON(strings.NewReader(payBatchABI))
	if err != nil {
		panic("parse payBatch abi: " + err.Error())
	}
	payBatchSig = crypto.Keccak256Hash([]byte("payBatch(bytes32,(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32,bytes32,bytes32)[])"))
}

// Reader 封装链上读取能力。
type Reader struct {
	client       *ethclient.Client
	contractAddr common.Address
}

// NewReader 建立 RPC 连接。
func NewReader(rpcURL string, contractAddr common.Address) (*Reader, error) {
	client, err := ethclient.DialContext(context.Background(), rpcURL)
	if err != nil {
		return nil, fmt.Errorf("dial rpc: %w", err)
	}
	return &Reader{client: client, contractAddr: contractAddr}, nil
}

// LatestBlock 返回最新区块高度。
func (r *Reader) LatestBlock(ctx context.Context) (uint64, error) {
	header, err := r.client.HeaderByNumber(ctx, nil)
	if err != nil {
		return 0, fmt.Errorf("header: %w", err)
	}
	return header.Number.Uint64(), nil
}

// NonceOf 返回 payer 在 tUSD8 上已使用的 nonce 数量（用于判断授权是否已消费）。
// 注意：这是 ERC-20 Permit 风格的 nonces，与 EIP-3009 的 authorizationState 不同。
// relayer 可用它做预校验，避免广播已知会失败的交易。
func (r *Reader) NonceOf(ctx context.Context, owner common.Address) (*big.Int, error) {
	// tUSD8 的 nonces(address) 选择器：0x7ecebe00
	data := crypto.Keccak256([]byte("nonces(address)"))[:4]
	data = append(data, common.LeftPadBytes(owner.Bytes(), 32)...)
	res, err := r.client.CallContract(ctx, ethereum.CallMsg{
		To:   &r.contractAddr,
		Data: data,
	}, nil)
	if err != nil {
		return nil, fmt.Errorf("call nonces: %w", err)
	}
	if len(res) == 0 {
		return big.NewInt(0), nil
	}
	return new(big.Int).SetBytes(res), nil
}

// Relayer 执行器核心。
type Relayer struct {
	reader     *Reader
	key        *ecdsa.PrivateKey
	addr       common.Address
	chainID    *big.Int
	tUSD8Addr  common.Address
	domainSep  []byte
	domainOnce sync.Once
	nonceMu    sync.Mutex
	nextNonce  uint64
	nonceReady bool
	logger     *slog.Logger
}

// NewRelayer 构造 relayer。
func NewRelayer(client *ethclient.Client, privateKeyHex string, contractAddr, tUSD8Addr common.Address, logger *slog.Logger) (*Relayer, error) {
	key, err := crypto.HexToECDSA(privateKeyHex)
	if err != nil {
		return nil, fmt.Errorf("parse private key: %w", err)
	}
	addr := crypto.PubkeyToAddress(key.PublicKey)
	chainID, err := client.ChainID(context.Background())
	if err != nil {
		return nil, fmt.Errorf("chain id: %w", err)
	}
	return &Relayer{
		reader:   &Reader{client: client, contractAddr: contractAddr},
		key:      key,
		addr:     addr,
		chainID:  chainID,
		tUSD8Addr: tUSD8Addr,
		logger:   logger,
	}, nil
}

// domainSeparatorTypeHash 是 EIP-712 域分隔符的类型哈希。
var domainSeparatorTypeHash = crypto.Keccak256Hash([]byte("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"))

func (r *Relayer) ensureDomainSeparator(ctx context.Context) error {
	if len(r.domainSep) > 0 {
		return nil
	}
	var err error
	r.domainOnce.Do(func() {
		// 直接计算 DOMAIN_SEPARATOR()，避免依赖链上合约返回值。
		nameHash := crypto.Keccak256Hash([]byte("tUSD8"))
		versionHash := crypto.Keccak256Hash([]byte("2"))
		chainID, chainErr := r.reader.client.ChainID(ctx)
		if chainErr != nil {
			err = chainErr
			return
		}
		// 手动构造 domain separator encoding（与 Solidity abi.encode 一致）
		encoded := append(domainSeparatorTypeHash[:], nameHash[:]...)
		encoded = append(encoded, versionHash[:]...)
		encoded = append(encoded, common.LeftPadBytes(chainID.Bytes(), 32)...)
		encoded = append(encoded, common.LeftPadBytes(r.tUSD8Addr.Bytes(), 32)...)
		r.domainSep = crypto.Keccak256Hash(encoded).Bytes()
		r.logger.Info("domain separator computed", "chainID", chainID.String(), "tUSD8", r.tUSD8Addr.Hex(), "domainSep", crypto.Keccak256Hash(encoded).Hex())
	})
	return err
}

func (r *Relayer) ensureNonce(ctx context.Context) error {
	r.nonceMu.Lock()
	defer r.nonceMu.Unlock()
	if r.nonceReady {
		return nil
	}
	n, err := r.reader.client.PendingNonceAt(ctx, r.addr)
	if err != nil {
		return fmt.Errorf("pending nonce: %w", err)
	}
	r.nextNonce, r.nonceReady = n, true
	return nil
}

func (r *Relayer) allocateNonce() uint64 {
	r.nonceMu.Lock()
	defer r.nonceMu.Unlock()
	n := r.nextNonce
	r.nextNonce++
	return n
}

func (r *Relayer) resyncNonce(ctx context.Context) error {
	r.nonceMu.Lock()
	defer r.nonceMu.Unlock()
	n, err := r.reader.client.PendingNonceAt(ctx, r.addr)
	if err == nil {
		r.nextNonce = n
		r.nonceReady = true
	}
	return err
}

func invoiceNonce(paymentAddr common.Address, invoiceID common.Hash) common.Hash {
	return crypto.Keccak256Hash(abiEncodeAddressHash(paymentAddr, invoiceID))
}

func abiEncodeAddressHash(addr common.Address, value common.Hash) []byte {
	return append(common.LeftPadBytes(addr.Bytes(), 32), value.Bytes()...)
}

func (r *Relayer) verifySignature(ctx context.Context, order Order) error {
	if order.V != 27 && order.V != 28 {
		return fmt.Errorf("invalid v: %d", order.V)
	}
	if err := r.ensureDomainSeparator(ctx); err != nil {
		return err
	}
	typeHash := crypto.Keccak256Hash([]byte("TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"))
	args := abi.Arguments{{Type: mustABIType("bytes32")}, {Type: mustABIType("address")}, {Type: mustABIType("address")}, {Type: mustABIType("uint256")}, {Type: mustABIType("uint256")}, {Type: mustABIType("uint256")}, {Type: mustABIType("bytes32")}}
	encoded, err := args.Pack(typeHash, order.Payer, order.Merchant, order.Value, order.ValidAfter, order.ValidBefore, order.Nonce)
	if err != nil {
		return fmt.Errorf("pack struct: %w", err)
	}
	digest := crypto.Keccak256Hash(append(append([]byte("\x19\x01"), r.domainSep...), crypto.Keccak256Hash(encoded).Bytes()...))
	fmt.Fprintf(os.Stderr, "[RELAYER DEBUG] domainSep=%x\n", r.domainSep)
	fmt.Fprintf(os.Stderr, "[RELAYER DEBUG] encoded=%x\n", encoded)
	fmt.Fprintf(os.Stderr, "[RELAYER DEBUG] digest=%s\n", digest.Hex())
	sig := make([]byte, 65)
	copy(sig[:32], order.R.Bytes())
	copy(sig[32:64], order.S.Bytes())
	sig[64] = order.V - 27
	pub, err := crypto.SigToPub(digest.Bytes(), sig)
	if err != nil {
		return fmt.Errorf("recover signer: %w", err)
	}
	recovered := crypto.PubkeyToAddress(*pub)
	if recovered != order.Payer {
		return fmt.Errorf("signer mismatch: recovered %s, payer %s", recovered.Hex(), order.Payer.Hex())
	}
	return nil
}

func mustABIType(name string) abi.Type {
	t, err := abi.NewType(name, "", nil)
	if err != nil {
		panic(err)
	}
	return t
}

// Relay 接收前端订单，组装 payBatch 并广播。
func (r *Relayer) Relay(ctx context.Context, req RelayRequest) (*RelayResponse, error) {
	if len(req.Orders) == 0 {
		return nil, fmt.Errorf("empty orders")
	}
	if len(req.Orders) > MaxBatchSize {
		return nil, fmt.Errorf("batch size %d exceeds max %d", len(req.Orders), MaxBatchSize)
	}

	batchID := common.HexToHash(req.BatchID)
	if batchID == (common.Hash{}) {
		return nil, fmt.Errorf("invalid batchId")
	}

	orders := make([]Order, 0, len(req.Orders))
	for i, oj := range req.Orders {
		o, err := parseOrder(oj)
		if err != nil {
			return nil, fmt.Errorf("order %d: %w", i, err)
		}
		orders = append(orders, o)
	}

	// 基本参数预校验
	for i, o := range orders {
		if o.Value.Sign() <= 0 {
			return nil, fmt.Errorf("order %d: value must be positive", i)
		}
		if o.ValidBefore.Cmp(o.ValidAfter) <= 0 {
			return nil, fmt.Errorf("order %d: validBefore must be greater than validAfter", i)
		}
		if o.Payer == (common.Address{}) {
			return nil, fmt.Errorf("order %d: payer is zero address", i)
		}
		if o.Merchant == (common.Address{}) {
			return nil, fmt.Errorf("order %d: merchant is zero address", i)
		}
		if o.Nonce != invoiceNonce(r.reader.contractAddr, o.InvoiceId) {
			return nil, fmt.Errorf("order %d: nonce not bound to invoiceId", i)
		}
		if err := r.verifySignature(ctx, o); err != nil {
			return nil, fmt.Errorf("order %d: signature verification failed: %w", i, err)
		}
	}

	// 构造 calldata（orders 已经是具有正确 Go 类型的结构体，可直接 abi.Pack）
	data, err := paymentABI.Pack("payBatch", batchID, orders)
	if err != nil {
		return nil, fmt.Errorf("pack calldata: %w", err)
	}

	// 构造交易
	if err := r.ensureNonce(ctx); err != nil {
		return nil, err
	}
	nonce := r.allocateNonce()
	gasPrice, err := r.reader.client.SuggestGasPrice(ctx)
	if err != nil {
		gasPrice = big.NewInt(1e9) // fallback 1 gwei
		r.logger.Warn("suggest gas price failed, using fallback", "err", err)
	} else if maxGasPriceStr := os.Getenv("MAX_GAS_PRICE"); maxGasPriceStr != "" {
		maxGasPrice, ok := new(big.Int).SetString(maxGasPriceStr, 10)
		if ok && gasPrice.Cmp(maxGasPrice) > 0 {
			gasPrice = maxGasPrice
			r.logger.Warn("gas price capped by MAX_GAS_PRICE", "capped", gasPrice.String())
		}
	}
	gasLimit, err := r.reader.client.EstimateGas(ctx, ethereum.CallMsg{
		From: r.addr,
		To:   &r.reader.contractAddr,
		Data: data,
	})
	if err != nil {
		gasLimit = uint64(len(orders)) * 100000 // fallback per-order gas
		r.logger.Warn("estimate gas failed, using fallback", "err", err, "gasLimit", gasLimit)
	}
	// 留点余量
	gasLimit = gasLimit * 6 / 5

	tx := types.NewTransaction(nonce, r.reader.contractAddr, big.NewInt(0), gasLimit, gasPrice, data)
	signedTx, err := types.SignTx(tx, types.NewEIP155Signer(r.chainID), r.key)
	if err != nil {
		_ = r.resyncNonce(ctx)
		return nil, fmt.Errorf("sign tx: %w", err)
	}

	if err := r.reader.client.SendTransaction(ctx, signedTx); err != nil {
		_ = r.resyncNonce(ctx)
		return nil, fmt.Errorf("send tx: %w", err)
	}

	r.logger.Info("batch submitted", "tx", signedTx.Hash().Hex(), "orders", len(orders))

	return &RelayResponse{
		TxHash: signedTx.Hash().Hex(),
		Status: "submitted",
	}, nil
}

func parseOrder(oj OrderJSON) (Order, error) {
	o := Order{}

	payer := common.HexToAddress(oj.Payer)
	if payer == (common.Address{}) {
		return o, fmt.Errorf("invalid payer")
	}
	o.Payer = payer

	merchant := common.HexToAddress(oj.Merchant)
	if merchant == (common.Address{}) {
		return o, fmt.Errorf("invalid merchant")
	}
	o.Merchant = merchant

	value, ok := new(big.Int).SetString(oj.Value, 10)
	if !ok || value.Sign() <= 0 {
		return o, fmt.Errorf("invalid value")
	}
	o.Value = value

	validAfter, ok := new(big.Int).SetString(oj.ValidAfter, 10)
	if !ok {
		return o, fmt.Errorf("invalid validAfter")
	}
	o.ValidAfter = validAfter

	validBefore, ok := new(big.Int).SetString(oj.ValidBefore, 10)
	if !ok {
		return o, fmt.Errorf("invalid validBefore")
	}
	o.ValidBefore = validBefore

	nonce := common.HexToHash(oj.Nonce)
	if nonce == (common.Hash{}) {
		return o, fmt.Errorf("invalid nonce")
	}
	o.Nonce = nonce

	o.V = oj.V

	r := common.HexToHash(oj.R)
	if r == (common.Hash{}) {
		return o, fmt.Errorf("invalid r")
	}
	o.R = r

	s := common.HexToHash(oj.S)
	if s == (common.Hash{}) {
		return o, fmt.Errorf("invalid s")
	}
	o.S = s

	paymentID := common.HexToHash(oj.PaymentID)
	if paymentID == (common.Hash{}) {
		return o, fmt.Errorf("invalid paymentId")
	}
	o.PaymentId = paymentID

	invoiceID := common.HexToHash(oj.InvoiceID)
	if invoiceID == (common.Hash{}) {
		return o, fmt.Errorf("invalid invoiceId")
	}
	o.InvoiceId = invoiceID

	return o, nil
}
