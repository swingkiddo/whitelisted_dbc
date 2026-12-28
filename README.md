# Whitelisted Meteora DBC

Launch a token on a Meteora bonding curve where only wallets on your list can buy. Anyone who holds the token can sell at any time.

It runs on Solana devnet. You get the on-chain program, a small server that keeps the list, and a page to try it.

## How a buy works

1. A wallet asks to buy.
2. Your server checks its list. If the wallet is on it, the server signs the buy.
3. The token's transfer hook, a small program that runs on every transfer, looks for that signature. If it's missing, the whole transaction fails.

The list stays on your server. The chain only sees the signature.

When the curve fills, Meteora removes the hook and the token trades like any other.

## Launch your own

You need Docker and 0.1 devnet SOL, which is free at https://faucet.solana.com.

```bash
git clone https://github.com/swingkiddo/whitelisted_dbc
cd whitelisted_dbc
cp .env.example .env     # set your token name, symbol and wallet cap
docker compose up
```

It shows a wallet address. Send the SOL there and the launch continues by itself. Then open http://localhost:4380.

This uses a hook that is already deployed on devnet, so nothing has to be compiled.

**Changing settings later.** After you edit `DEMO_MODE` in `.env`, run `docker compose up -d`. The name, symbol and cap are fixed at launch. To launch another token:

```bash
docker compose run --rm launch --new
docker compose up -d --force-recreate
```

### Without Docker

You need Node 22. The same `.env` works. The launch uses your Solana CLI wallet if it has enough devnet SOL. If not, it creates one and shows you the address.

```bash
npm run install:all
npm run launch:devnet
npm run dev:server
npm run dev:web          # in a second terminal, then open http://localhost:4382
```

## Try it

Set your wallet to devnet and connect it.

1. Press **Buy**. The hook rejects it with error 7007, because your wallet isn't on the list.
2. Press **Add to whitelist**.
3. Press **Buy** again and approve it in your wallet. This time it goes through.
4. Enter `0.1` and press **Buy**. The hook rejects it with error 7009, because it would put you over the wallet cap.

## Wallet cap (optional)

A whitelist alone doesn't stop the first buyer from taking the whole curve. A wallet cap does.

The default is 5% of supply. To change it, set `MAX_WALLET_CAP_PCT` in `.env` before you launch. Use 0 for no cap.

You can't change the cap after launch.

## Deploy your own hook

Change the code in `program/src`, then build it, deploy your own copy and launch a pool with it. You don't need to install Rust or the Solana tools:

```bash
docker compose run --rm deployer
docker compose up -d --force-recreate
```

This needs 0.35 devnet SOL. It shows the wallet address and waits for the SOL. The first run takes longer, because the image includes Rust and the Solana tools.

To see the curve fill and the hook go away, run `npm run demo:e2e`. It does the whole cycle on a small test pool.

## Check it yourself

These transactions come from one test token on devnet. Its cap was 35%, not the default 5%.

- **A listed wallet can buy.** [Open the buy](https://solscan.io/tx/8AqKpBkAY5WgB5AG2ytis4wEzVHgRxSFctYyAZeitE9TSry2wTvDpEjWhamvTSztSMrSjtautAmA3QWGRvYFEin?cluster=devnet). It has two signers, the buyer and the server, and the approval comes right before the swap.
- **Selling needs no approval.** [Open the sell](https://solscan.io/tx/484m2L8w4ZWEXUpmscVitXDEeBQxSNkmhnr9WKHcx5KJH4PGD5wqww7aGAfjHes6gmCEaXWy7f59vx3x6BevGJkX?cluster=devnet). The seller is the only signer.
- **The rules end when the curve fills.** [This transaction](https://solscan.io/tx/4tmTtdNpsaiHN42Gg98JqUiu3oRy5uxwdkJDc4Ut2QeiDrKpLpfqp7fpdeT7o1DX7UKrBHMtc9g3c6NSKmZsr4uF?cluster=devnet) moved the token to a normal Meteora pool. On [the token](https://explorer.solana.com/address/4RuQKpQgP1hfswaHChUjXJrVD1VCCEn2rsL4V1CG7wH6?cluster=devnet), the hook and its authority are now empty, so nobody can put it back. After that, [a plain wallet transfer](https://solscan.io/tx/37NktfB6qDxdLjGrBX94zWLm8ws8AjoqPeG5MTVdHD3Z7qe7fm99RoQ8NN96bis5TtLHZLjyX5pQvtC56HZMd4FP?cluster=devnet) went through.

**The rejections.** This command launches a test pool with your own devnet wallet and checks that each of these fails with the right error. The last run cost about 0.3 devnet SOL.

```bash
npm run demo:e2e
```

| Error | What was tried |
|---|---|
| 7007 | A buy without the server's approval |
| 7008 | A buy with a fake approval |
| 7009 | A buy that goes over the wallet cap |
| 7010 | A transfer to another wallet while the curve is live |

**The deployed program is the code in this repo.** Build it with the Docker command above, download the live one, and compare. The two hashes should match:

```bash
solana program dump 5ZLjpVHNyzMZCX7mLyaaQq6BTEAQ6dSSBkYsQKQcTVMX hook.so -u devnet
sha256sum hook.so program/target/deploy/whitelisted_dbc_hook.so
```

## Before you use it for real

- **You control the list,** so buyers have to trust you to run it fairly.
- **In the demo, anyone can edit the list.** Set `DEMO_MODE=false` in `.env` to turn that off. Then nobody can be added from the page, so put your own check in `server/src/whitelist.ts`.
- **The list is kept in memory** and resets when the server restarts. To use a database, replace the store in `server/src/whitelist.ts`.
- **If your server goes down, buying stops.** Selling still works.
- **The cap is per wallet.** One person with three listed wallets gets three caps.
- **The shared devnet hook can still be upgraded** by the wallet that deployed it. For a real launch, deploy your own and lock it.

## What's in the repo

| Folder | What it does |
|---|---|
| `program/` | The transfer hook, written in Rust |
| `server/` | Keeps the list and signs approved buys |
| `web/` | The page |
| `scripts/` | Launch, test and graduate a pool on devnet |
| `docker/` | The same steps in containers |

Run all tests and builds with `npm run check:all`.

Using a coding agent? Point it at [`AGENTS.md`](./AGENTS.md) for the exact SDK calls, account layouts and error codes.

## License

MIT
