import './polyfills';
import { createRoot } from 'react-dom/client';
import { PrivyProvider } from '@privy-io/react-auth';
import { createSolanaRpc, createSolanaRpcSubscriptions, devnet } from '@solana/kit';
import {
  LIVE_HELIUS_DEVNET_WSS,
  PRIVY_APP_ID,
  SOLANA_DEVNET_RPC_URL,
} from './config/constants';
import { GlobalClockProvider } from './context/GlobalClockContext';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <PrivyProvider
    appId={PRIVY_APP_ID}
    config={{
      appearance: {
        theme: 'dark',
        accentColor: '#4ade80',
        landingHeader: 'TerritoryX',
        loginMessage: 'Continue with Google or Email OTP to enter TerritoryX',
        walletChainType: 'solana-only',
        walletList: [],
      },
      loginMethods: ['google', 'email'],
      externalWallets: {
        disableAllExternalWallets: true,
        walletConnect: {
          enabled: false,
        },
      },
      embeddedWallets: {
        showWalletUIs: false,
        solana: {
          createOnLogin: 'users-without-wallets',
        },
      },
      solana: {
        rpcs: {
          'solana:devnet': {
            rpc: createSolanaRpc(devnet(SOLANA_DEVNET_RPC_URL)),
            rpcSubscriptions: createSolanaRpcSubscriptions(devnet(LIVE_HELIUS_DEVNET_WSS)),
            blockExplorerUrl: 'https://solscan.io?cluster=devnet',
          },
        },
      },
    }}
  >
    <GlobalClockProvider>
      <App />
    </GlobalClockProvider>
  </PrivyProvider>
);
