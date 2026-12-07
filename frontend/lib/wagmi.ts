import { http, createConfig, cookieStorage, createStorage } from 'wagmi'
import { mainnet, sepolia } from 'wagmi/chains'
import { injected, metaMask } from 'wagmi/connectors'
import type { Chain } from 'viem'

const isLocal = process.env.NEXT_PUBLIC_CHAIN === 'local'

export const aevumTestnet = {
  id: 44005,
  name: 'Aevum Testnet',
  nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 },
  rpcUrls: {
    default: { http: ['https://rpc-test.qday.info'] },
    public: { http: ['https://rpc-test.qday.info'] },
  },
  blockExplorers: {
    default: { name: 'Aevum Explorer', url: 'https://explorer-test.qday.info' },
  },
  testnet: true,
} as const

export const activeChain: Chain = isLocal
  ? {
      id: 31337,
      name: 'Anvil Local',
      nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
      rpcUrls: { default: { http: ['http://127.0.0.1:8546'] }, public: { http: ['http://127.0.0.1:8546'] } },
      testnet: true,
    }
  : aevumTestnet

export const config = createConfig({
  chains: [activeChain, mainnet, sepolia],
  connectors: [injected(), metaMask()],
  transports: {
    [activeChain.id]: http(isLocal ? 'http://127.0.0.1:8546' : 'https://rpc-test.qday.info'),
    [mainnet.id]: http(),
    [sepolia.id]: http(),
  },
  storage: createStorage({ storage: cookieStorage }),
  ssr: true,
})
