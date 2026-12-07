// SPDX-License-Identifier: MIT
package relayer

import (
	"crypto/ecdsa"
	"crypto/rand"
	"fmt"
	"math/big"
	"sync"
	"testing"

	"github.com/ethereum/go-ethereum/accounts/abi"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/crypto"
)

func TestInvoiceNonceDeterministic(t *testing.T) {
	payment := common.HexToAddress("0x1234567890123456789012345678901234567890")
	inv := common.HexToHash("0xdeadbeef")
	n1 := invoiceNonce(payment, inv)
	n2 := invoiceNonce(payment, inv)
	if n1 != n2 {
		t.Fatal("invoiceNonce not deterministic")
	}
	if n1 == (common.Hash{}) {
		t.Fatal("invoiceNonce returned zero")
	}
	if invoiceNonce(payment, common.HexToHash("0xcafe")) == n1 {
		t.Fatal("different invoiceId collides")
	}
}

func TestConcurrentNonceAllocationUnique(t *testing.T) {
	r := &Relayer{nonceMu: sync.Mutex{}, nextNonce: 42, nonceReady: true}
	seen := make(map[uint64]bool)
	var mu sync.Mutex
	var wg sync.WaitGroup
	for i := 0; i < 50; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			n := r.allocateNonce()
			mu.Lock()
			if seen[n] {
				t.Errorf("duplicate nonce allocated: %d", n)
			}
			seen[n] = true
			mu.Unlock()
		}()
	}
	wg.Wait()
	if len(seen) != 50 {
		t.Fatalf("expected 50 unique nonces, got %d", len(seen))
	}
}

func TestVerifySignatureRecovery(t *testing.T) {
	key, err := ecdsa.GenerateKey(crypto.S256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	payer := crypto.PubkeyToAddress(key.PublicKey)

	typeHash := crypto.Keccak256Hash([]byte("TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"))
	args := abi.Arguments{
		{Type: mustABIType("bytes32")},
		{Type: mustABIType("address")},
		{Type: mustABIType("address")},
		{Type: mustABIType("uint256")},
		{Type: mustABIType("uint256")},
		{Type: mustABIType("uint256")},
		{Type: mustABIType("bytes32")},
	}
	merchant := common.HexToAddress("0x1111111111111111111111111111111111111111")
	value := big.NewInt(1e6)
	validAfter := big.NewInt(1)
	validBefore := big.NewInt(2)
	nonce := common.HexToHash("0x1234")
	packed, err := args.Pack(typeHash, payer, merchant, value, validAfter, validBefore, nonce)
	if err != nil {
		t.Fatal(err)
	}
	structHash := crypto.Keccak256Hash(packed)
	fakeDomainSep := common.HexToHash("0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
	digest := crypto.Keccak256Hash(append([]byte("\x19\x01"), append(fakeDomainSep.Bytes(), structHash.Bytes()...)...))

	sig, err := crypto.Sign(digest.Bytes(), key)
	if err != nil {
		t.Fatal(err)
	}

	relayer := &Relayer{
		tUSD8Addr: common.HexToAddress("0xdead"),
		domainSep: fakeDomainSep.Bytes(),
	}
	order := Order{
		Payer:       payer,
		Merchant:    merchant,
		Value:       value,
		ValidAfter:  validAfter,
		ValidBefore: validBefore,
		Nonce:       nonce,
		V:           sig[64] + 27,
		R:           common.BytesToHash(sig[:32]),
		S:           common.BytesToHash(sig[32:64]),
		PaymentId:   common.HexToHash("0x1"),
		InvoiceId:   nonce,
	}

	if err := relayer.verifySignature(nil, order); err != nil {
		t.Fatalf("valid signature rejected: %v", err)
	}

	bad := order
	bad.Payer = common.HexToAddress("0x2222222222222222222222222222222222222222")
	if err := relayer.verifySignature(nil, bad); err == nil {
		t.Fatal("expected signature mismatch error")
	}

	badV := order
	badV.V = 99
	if err := relayer.verifySignature(nil, badV); err == nil {
		t.Fatal("expected invalid v error")
	}
}

func TestParseOrderRejectsZeroAddress(t *testing.T) {
	_, err := parseOrder(OrderJSON{Payer: "0x0", Merchant: common.HexToAddress("0x1").Hex(), Value: "100", ValidAfter: "1", ValidBefore: "2", Nonce: "0x1", V: 27, R: "0x1", S: "0x1", PaymentID: "0x1", InvoiceID: "0x1"})
	if err == nil {
		t.Fatal("expected zero address rejection")
	}
	fmt.Println("zero address rejected:", err)
}
