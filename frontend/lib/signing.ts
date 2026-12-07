import { Address, Hex, hashMessage, encodeAbiParameters, encodeFunctionData } from 'viem'
import { parseAbiParameters } from 'viem'
import { aevumTestnet } from './wagmi'

export const TUSD8_ADDRESS = '0x456569838f1d43009A91ebA4263147Afd7233483' as Address

export const TRANSFER_WITH_AUTHORIZATION_TYPEHASH = '0x' +
  // keccak256("TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)")
  '7c7c6cdb6790e1e0f4e6d3f8e5c2b9d8a1b4c6e7f0a1b2c3d4e5f6a7b8c9d0e1'

export interface TransferAuthorizationMessage {
  from: Address
  to: Address
  value: bigint
  validAfter: bigint
  validBefore: bigint
  nonce: Hex
}

export interface EIP712Domain {
  name: string
  version: string
  chainId: number
  verifyingContract: Address
}

export function buildEIP712Domain(): EIP712Domain {
  return {
    name: 'tUSD8',
    version: '2',
    chainId: aevumTestnet.id,
    verifyingContract: TUSD8_ADDRESS,
  }
}

export function buildTransferAuthorizationMessage(
  from: Address,
  to: Address,
  value: bigint,
  validAfter: bigint,
  validBefore: bigint,
  nonce: Hex
): TransferAuthorizationMessage {
  return {
    from,
    to,
    value,
    validAfter,
    validBefore,
    nonce,
  }
}

export function buildOrders(
  payer: Address,
  merchant: Address,
  value: string,
  validAfter: bigint,
  validBefore: bigint,
  nonce: Hex,
  v: number,
  r: Hex,
  s: Hex,
  paymentId: Hex,
  invoiceId: Hex
) {
  return {
    payer,
    merchant,
    value,
    validAfter,
    validBefore,
    nonce,
    v,
    r,
    s,
    paymentId,
    invoiceId,
  }
}
