package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/ethereum/go-ethereum"
	"github.com/ethereum/go-ethereum/accounts/abi"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/crypto"
	"github.com/ethereum/go-ethereum/ethclient"
)

const (
	rpcURL    = "http://127.0.0.1:8546"
	apiURL    = "http://127.0.0.1:8080"
	relayURL  = "http://127.0.0.1:8081/relay"
)

type CreateOrderReq struct {
	Merchant    string `json:"merchant"`
	Amount      string `json:"amount"`
	InvoiceId   string `json:"invoiceId"`
	ValidAfter  string `json:"validAfter"`
	ValidBefore string `json:"validBefore"`
}

type CreateOrderResp struct {
	PaymentId   string `json:"paymentId"`
	InvoiceId   string `json:"invoiceId"`
	Nonce       string `json:"nonce"`
	ValidAfter  int64  `json:"validAfter"`
	ValidBefore int64  `json:"validBefore"`
	Merchant    string `json:"merchant"`
	Amount      string `json:"amount"`
}

type OrderResp struct {
	PaymentId string `json:"paymentId"`
	State     string `json:"state"`
	Merchant  string `json:"merchant"`
	Amount    string `json:"amount"`
	TxHash    string `json:"txHash,omitempty"`
}

type RelayOrder struct {
	Payer      common.Address
	Merchant   common.Address
	Value      string
	ValidAfter string
	ValidBefore string
	Nonce      common.Hash
	V          uint8
	R          common.Hash
	S          common.Hash
	PaymentId  common.Hash
	InvoiceId  common.Hash
}

type RelayReq struct {
	BatchId string     `json:"batchId"`
	Orders  []RelayOrder `json:"orders"`
}

type RelayResp struct {
	TxHash string `json:"txHash"`
	Status string `json:"status"`
}

func httpPost(url string, body interface{}) ([]byte, error) {
	b, _ := json.Marshal(body)
	resp, err := http.Post(url, "application/json", strings.NewReader(string(b)))
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	return io.ReadAll(resp.Body)
}

func httpGet(url string) ([]byte, error) {
	resp, err := http.Get(url)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	return io.ReadAll(resp.Body)
}

func main() {
	tusd8Addr := common.HexToAddress(os.Getenv("TUSD8_ADDRESS"))
	privateKeyHex := os.Getenv("PRIVATE_KEY")
	if strings.HasPrefix(privateKeyHex, "0x") {
		privateKeyHex = privateKeyHex[2:]
	}
	key, err := crypto.HexToECDSA(privateKeyHex)
	if err != nil {
		fmt.Fprintf(os.Stderr, "parse key: %v\n", err)
		os.Exit(1)
	}
	payer := crypto.PubkeyToAddress(key.PublicKey)
	fmt.Printf("Payer: %s\n", payer.Hex())

	client, err := ethclient.Dial(rpcURL)
	if err != nil {
		fmt.Fprintf(os.Stderr, "dial rpc: %v\n", err)
		os.Exit(1)
	}
	defer client.Close()

	// Step 1: Create order via API
	fmt.Println("\n=== Step 1: Create order via API ===")
	now := time.Now().Unix()
	req := CreateOrderReq{
		Merchant:    payer.Hex(),
		Amount:      "1000000",
		InvoiceId:   "0x1111111111111111111111111111111111111111111111111111111111111111",
		ValidAfter:  fmt.Sprintf("%d", now-100),
		ValidBefore: fmt.Sprintf("%d", now+3600),
	}
	body, err := httpPost(apiURL+"/api/v1/orders", req)
	if err != nil {
		fmt.Fprintf(os.Stderr, "create order: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("Response: %s\n", string(body))
	var coResp CreateOrderResp
	json.Unmarshal(body, &coResp)
	if coResp.PaymentId == "" {
		fmt.Fprintf(os.Stderr, "failed to create order: %s\n", string(body))
		os.Exit(1)
	}
	fmt.Printf("PaymentId: %s\n", coResp.PaymentId)
	fmt.Printf("InvoiceId: %s\n", coResp.InvoiceId)
	fmt.Printf("Nonce: %s\n", coResp.Nonce)
	fmt.Printf("ValidAfter: %d\n", coResp.ValidAfter)
	fmt.Printf("ValidBefore: %d\n", coResp.ValidBefore)

	// Step 2: Get DOMAIN_SEPARATOR from tUSD8
	fmt.Println("\n=== Step 2: Get DOMAIN_SEPARATOR ===")
	domainSelector := crypto.Keccak256([]byte("DOMAIN_SEPARATOR()"))[:4]
	domainData, err := client.CallContract(context.Background(), ethereum.CallMsg{
		To:   &tusd8Addr,
		Data: domainSelector,
	}, nil)
	if err != nil {
		fmt.Fprintf(os.Stderr, "call DOMAIN_SEPARATOR: %v\n", err)
		os.Exit(1)
	}
	domainSep := common.BytesToHash(domainData)
	fmt.Printf("DomainSeparator (on-chain): %s\n", domainSep.Hex())

	// 计算 DOMAIN_SEPARATOR 用于对比
	domainTypeHash := crypto.Keccak256Hash([]byte("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"))
	nameHash := crypto.Keccak256Hash([]byte("tUSD8"))
	versionHash := crypto.Keccak256Hash([]byte("2"))
	chainIDVal, _ := client.ChainID(context.Background())
	domainEncoded := append(domainTypeHash[:], nameHash[:]...)
	domainEncoded = append(domainEncoded, versionHash[:]...)
	domainEncoded = append(domainEncoded, common.LeftPadBytes(chainIDVal.Bytes(), 32)...)
	domainEncoded = append(domainEncoded, common.LeftPadBytes(tusd8Addr.Bytes(), 32)...)
	computedDomain := crypto.Keccak256Hash(domainEncoded)
	fmt.Printf("DomainSeparator (computed): %s\n", computedDomain.Hex())
	fmt.Printf("ChainID: %s, tUSD8: %s\n", chainIDVal.String(), tusd8Addr.Hex())

	// Step 3: Build EIP-712 message and sign
	fmt.Println("\n=== Step 3: Build and sign EIP-712 ===")
	typeHash := crypto.Keccak256([]byte("TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"))
	// Manually build struct hash (avoid abi.Arguments.Pack type issues)
	encodeAddr := func(a common.Address) []byte { return common.LeftPadBytes(a.Bytes(), 32) }
	encodeU256 := func(v *big.Int) []byte { return common.LeftPadBytes(v.Bytes(), 32) }
	encodeB32 := func(h common.Hash) []byte { return h[:] }

	structData := append(typeHash[:], encodeAddr(payer)...)
	structData = append(structData, encodeAddr(common.HexToAddress(coResp.Merchant))...)
	structData = append(structData, encodeU256(big.NewInt(1000000))...)
	structData = append(structData, encodeU256(big.NewInt(coResp.ValidAfter))...)
	structData = append(structData, encodeU256(big.NewInt(coResp.ValidBefore))...)
	structData = append(structData, encodeB32(common.HexToHash(coResp.Nonce))...)
	fmt.Printf("[E2E DEBUG] structData=%x\n", structData)
	structHash := crypto.Keccak256Hash(structData)
	digest := crypto.Keccak256Hash(
		append(append([]byte("\x19\x01"), domainSep.Bytes()...), structHash.Bytes()...),
	)
	fmt.Printf("Digest: %s\n", digest.Hex())

	sig, err := crypto.Sign(digest.Bytes(), key)
	if err != nil {
		fmt.Fprintf(os.Stderr, "sign: %v\n", err)
		os.Exit(1)
	}
	// sig is 65 bytes: [r:32][s:32][v:1] where v is 0 or 1
	v := sig[64] + 27
	r := common.BytesToHash(sig[:32])
	s := common.BytesToHash(sig[32:64])
	fmt.Printf("V: %d, R: %s, S: %s\n", v, r.Hex(), s.Hex())
	// Local signature verification
	pub, err := crypto.SigToPub(digest.Bytes(), sig)
	if err != nil {
		fmt.Fprintf(os.Stderr, "local sig to pub: %v\n", err)
		os.Exit(1)
	}
	recovered := crypto.PubkeyToAddress(*pub)
	fmt.Printf("Recovered: %s\n", recovered.Hex())
	fmt.Printf("Payer:     %s\n", payer.Hex())
	if recovered != payer {
		fmt.Fprintf(os.Stderr, "LOCAL SIGNATURE VERIFICATION FAILED!\n")
		os.Exit(1)
	}
	fmt.Println("Local signature verification OK")

	// Step 4: Submit to Relayer
	fmt.Println("\n=== Step 4: Submit to Relayer ===")
	batchId := crypto.Keccak256Hash([]byte("batch-" + coResp.PaymentId))
	relayReq := RelayReq{
		BatchId: batchId.Hex(),
		Orders: []RelayOrder{
			{
				Payer:      payer,
				Merchant:   common.HexToAddress(coResp.Merchant),
				Value:      "1000000",
				ValidAfter: strconv.FormatInt(coResp.ValidAfter, 10),
				ValidBefore: strconv.FormatInt(coResp.ValidBefore, 10),
				Nonce:      common.HexToHash(coResp.Nonce),
				V:          v,
				R:          r,
				S:          s,
				PaymentId:  common.HexToHash(coResp.PaymentId),
				InvoiceId:  common.HexToHash(coResp.InvoiceId),
			},
		},
	}
	relayBody, err := httpPost(relayURL, relayReq)
	if err != nil {
		fmt.Fprintf(os.Stderr, "relay: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("Relay response: %s\n", string(relayBody))
	var relayResp RelayResp
	json.Unmarshal(relayBody, &relayResp)
	if relayResp.TxHash == "" {
		fmt.Fprintf(os.Stderr, "relay failed: %s\n", string(relayBody))
		os.Exit(1)
	}
	fmt.Printf("TxHash: %s\n", relayResp.TxHash)

	// Step 5: Poll order status until confirmed/finalized/failed
	fmt.Println("\n=== Step 5: Poll order status ===")
	for i := 0; i < 30; i++ {
		time.Sleep(2 * time.Second)
		body, err := httpGet(apiURL + "/api/v1/orders/" + coResp.PaymentId)
		if err != nil {
			fmt.Printf("poll error: %v\n", err)
			continue
		}
		var orderResp OrderResp
		json.Unmarshal(body, &orderResp)
		fmt.Printf("Poll %d: state=%s txHash=%s\n", i+1, orderResp.State, orderResp.TxHash)
		if orderResp.State == "confirmed" || orderResp.State == "finalized" || orderResp.State == "failed" {
			fmt.Printf("\n=== FINAL STATE: %s ===\n", orderResp.State)
			if orderResp.State == "confirmed" || orderResp.State == "finalized" {
				fmt.Println("SUCCESS: Payment closed-loop on local Anvil!")
			} else {
				fmt.Println("FAILURE: Payment failed")
				os.Exit(1)
			}
			return
		}
	}
	// Fallback: query transaction receipt directly via RPC
	fmt.Println("Indexer not yet updated, checking tx receipt via RPC...")
	txHash := relayResp.TxHash
	if txHash == "" {
		// Try to get from orders API one more time
		body, _ := httpGet(apiURL + "/api/v1/orders/" + coResp.PaymentId)
		var orderResp OrderResp
		json.Unmarshal(body, &orderResp)
		txHash = orderResp.TxHash
	}
	if txHash != "" {
		receiptBody, err := httpPost(rpcURL, map[string]interface{}{
			"jsonrpc": "2.0",
			"id":      1,
			"method":  "eth_getTransactionReceipt",
			"params":  []interface{}{txHash},
		})
		if err == nil {
			var receiptResp struct {
				Result map[string]interface{} `json:"result"`
			}
			json.Unmarshal(receiptBody, &receiptResp)
			if receiptResp.Result != nil {
				status := receiptResp.Result["status"]
				fmt.Printf("Tx status: %v (0x1=success, 0x0=failed)\n", status)
				if status == "0x1" {
					fmt.Println("SUCCESS: Transaction executed successfully on-chain!")
				} else {
					fmt.Println("FAILURE: Transaction reverted on-chain")
					os.Exit(1)
				}
				return
			}
		}
	}
	fmt.Fprintf(os.Stderr, "Timeout waiting for final state\n")
	os.Exit(1)
}

func mustABIType(name string) abi.Type {
	t, err := abi.NewType(name, "", nil)
	if err != nil {
		panic(err)
	}
	return t
}
