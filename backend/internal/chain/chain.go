// SPDX-License-Identifier: MIT
// Package chain 读取 Aevum 测试网上的 Payment 合约事件，并解码为领域事件。
package chain

import (
	"context"
	"fmt"
	"math/big"
	"strings"

	"github.com/ethereum/go-ethereum"
	"github.com/ethereum/go-ethereum/accounts/abi"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/core/types"
	"github.com/ethereum/go-ethereum/ethclient"
)

const paymentABIRaw = `[
	{"type":"event","name":"PaymentSettled","inputs":[{"name":"paymentId","type":"bytes32","indexed":true,"internalType":"bytes32"},{"name":"invoiceId","type":"bytes32","indexed":true,"internalType":"bytes32"},{"name":"payer","type":"address","indexed":true,"internalType":"address"},{"name":"merchant","type":"address","indexed":false,"internalType":"address"},{"name":"value","type":"uint256","indexed":false,"internalType":"uint256"}],"anonymous":false},
	{"type":"event","name":"PaymentFailed","inputs":[{"name":"paymentId","type":"bytes32","indexed":true,"internalType":"bytes32"},{"name":"invoiceId","type":"bytes32","indexed":true,"internalType":"bytes32"},{"name":"payer","type":"address","indexed":true,"internalType":"address"},{"name":"reason","type":"string","indexed":false,"internalType":"string"}],"anonymous":false},
	{"type":"event","name":"BatchExecuted","inputs":[{"name":"batchId","type":"bytes32","indexed":true,"internalType":"bytes32"},{"name":"total","type":"uint256","indexed":false,"internalType":"uint256"},{"name":"succeeded","type":"uint256","indexed":false,"internalType":"uint256"}],"anonymous":false}
]`

var (
	paymentABI abi.ABI
	logSigHash map[common.Hash]string
)

func init() {
	var err error
	paymentABI, err = abi.JSON(strings.NewReader(paymentABIRaw))
	if err != nil {
		panic("parse payment abi: " + err.Error())
	}
	logSigHash = make(map[common.Hash]string)
	for _, ev := range paymentABI.Events {
		logSigHash[ev.ID] = ev.Name
	}
}

// EventType 是事件分类。
type EventType string

const (
	EventPaymentSettled EventType = "PaymentSettled"
	EventPaymentFailed  EventType = "PaymentFailed"
	EventBatchExecuted  EventType = "BatchExecuted"
)

// Event 是解码后的领域事件。
type Event struct {
	Type EventType

	BlockNumber uint64
	TxHash      common.Hash
	LogIndex    uint

	PaymentID common.Hash
	InvoiceID common.Hash
	Payer     common.Address
	Merchant  common.Address
	Value     *big.Int

	BatchID   common.Hash
	Total     *big.Int
	Succeeded *big.Int

	Reason string
}

// Reader 包装 ethclient，按合约地址过滤并解码事件。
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

// LatestBlock 返回链上最新区块高度。
func (r *Reader) LatestBlock(ctx context.Context) (uint64, error) {
	header, err := r.client.HeaderByNumber(ctx, nil)
	if err != nil {
		return 0, fmt.Errorf("header: %w", err)
	}
	return header.Number.Uint64(), nil
}

// BlockHash 返回指定区块的 hash，用于 reorg 检测。
func (r *Reader) BlockHash(ctx context.Context, number uint64) (common.Hash, error) {
	blk, err := r.client.BlockByNumber(ctx, big.NewInt(int64(number)))
	if err != nil {
		return common.Hash{}, fmt.Errorf("block %d: %w", number, err)
	}
	return blk.Hash(), nil
}

// ChainID 返回当前链的 chain ID，用于校验配置是否与链一致。
func (r *Reader) ChainID(ctx context.Context) (*big.Int, error) {
	return r.client.ChainID(ctx)
}

// FilterLogs 在 [fromBlock, toBlock] 范围内拉取合约的三类事件日志。
func (r *Reader) FilterLogs(ctx context.Context, fromBlock, toBlock uint64) ([]types.Log, error) {
	sigs := make([]common.Hash, 0, len(logSigHash))
	for h := range logSigHash {
		sigs = append(sigs, h)
	}

	query := ethereum.FilterQuery{
		FromBlock: new(big.Int).SetUint64(fromBlock),
		ToBlock:   new(big.Int).SetUint64(toBlock),
		Addresses: []common.Address{r.contractAddr},
		Topics:    [][]common.Hash{sigs},
	}
	return r.client.FilterLogs(ctx, query)
}

// ParseLog 把原始日志解码为领域事件。
func (r *Reader) ParseLog(log types.Log) (*Event, error) {
	if len(log.Topics) == 0 {
		return nil, fmt.Errorf("no topics")
	}
	name, ok := logSigHash[log.Topics[0]]
	if !ok {
		return nil, fmt.Errorf("unknown sig %s", log.Topics[0].Hex())
	}

	ev := &Event{
		Type:        EventType(name),
		BlockNumber: log.BlockNumber,
		TxHash:      log.TxHash,
		LogIndex:    log.Index,
	}

	switch name {
	case "PaymentSettled":
		if len(log.Topics) < 4 || len(log.Data) < 64 {
			return nil, fmt.Errorf("invalid PaymentSettled log")
		}
		ev.PaymentID = common.BytesToHash(log.Topics[1].Bytes())
		ev.InvoiceID = common.BytesToHash(log.Topics[2].Bytes())
		ev.Payer = common.BytesToAddress(log.Topics[3].Bytes())
		ev.Merchant = common.BytesToAddress(log.Data[0:32])
		ev.Value = new(big.Int).SetBytes(log.Data[32:64])

	case "PaymentFailed":
		if len(log.Topics) < 4 || len(log.Data) < 32 {
			return nil, fmt.Errorf("invalid PaymentFailed log")
		}
		ev.PaymentID = common.BytesToHash(log.Topics[1].Bytes())
		ev.InvoiceID = common.BytesToHash(log.Topics[2].Bytes())
		ev.Payer = common.BytesToAddress(log.Topics[3].Bytes())
		offset := new(big.Int).SetBytes(log.Data[0:32]).Uint64()
		if offset+32 > uint64(len(log.Data)) {
			return nil, fmt.Errorf("invalid string offset")
		}
		length := new(big.Int).SetBytes(log.Data[offset : offset+32]).Uint64()
		if offset+32+length > uint64(len(log.Data)) {
			return nil, fmt.Errorf("invalid string length")
		}
		ev.Reason = string(log.Data[offset+32 : offset+32+length])

	case "BatchExecuted":
		if len(log.Topics) < 2 || len(log.Data) < 64 {
			return nil, fmt.Errorf("invalid BatchExecuted log")
		}
		ev.BatchID = common.BytesToHash(log.Topics[1].Bytes())
		ev.Total = new(big.Int).SetBytes(log.Data[0:32])
		ev.Succeeded = new(big.Int).SetBytes(log.Data[32:64])

	default:
		return nil, fmt.Errorf("unsupported event %s", name)
	}

	return ev, nil
}
