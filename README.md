# Whitelisted Meteora DBC

Launch a token on a Meteora bonding curve where only the wallets you approve can buy. Anyone who holds the token can sell at any time. This demo runs on Solana devnet.

![Every buy gets two checks: is the wallet on the whitelist, and is it under the wallet cap](docs/images/how-a-buy-works.png)

Your server keeps the list and signs approved buys. The token's transfer hook, a small on-chain program, rejects any buy without that signature. When the curve fills, Meteora removes the hook and the token trades like any other.

## Quick start

You need Docker and 0.1 devnet SOL, which is free at https://faucet.solana.com.

```bash
git clone https://github.com/swingkiddo/whitelisted_dbc
cd whitelisted_dbc
cp .env.example .env
docker compose up
```

1. It shows a wallet address. Send the SOL there, and the launch continues by itself.
2. Open http://localhost:4380.

<details>
<summary><b>No Docker? Use Node 22</b></summary>

```bash
npm run install:all
npm run launch:devnet
npm run dev:server
npm run dev:web          # in a second terminal
```

Then open http://localhost:4382. The launch uses your Solana CLI wallet if it has enough devnet SOL. If not, it creates one and shows you the address.

</details>

## Try it

Set your browser wallet to devnet, get it some SOL and connect it.

| Do this | What happens |
|---|---|
| Press **Buy** | Rejected with error 7007: you're not on the list |
| Press **Add to whitelist**, then **Buy** | Bought |
| Enter `0.1` and press **Buy** | Rejected with error 7009: that's over the wallet cap |

![A buy rejected because the wallet isn't on the whitelist](docs/images/rejected.png)

## Settings

Set these in `.env` before you launch.

| Setting | Default | What it does |
|---|---|---|
| `TOKEN_NAME` | `My Token` | Name of your token |
| `TOKEN_SYMBOL` | `MYT` | Its symbol |
| `MAX_WALLET_CAP_PCT` | `5` | The most one wallet can hold, in % of the supply. `0` means no cap |
| `DEMO_MODE` | `true` | Lets anyone edit the list from the page |

The name, symbol and cap can't be changed after launch. To launch another token:

```bash
docker compose run --rm launch --new
docker compose up -d --force-recreate
```

## Make it your own

**Change who can buy.** Put your own check in [`server/src/whitelist.ts`](server/src/whitelist.ts): a database, an X account, a Discord role or KYC. Then set `DEMO_MODE=false` in `.env`, so nobody can edit the list from the page, and rebuild:

```bash
docker compose up -d --build
```

**Change the rules.** Edit the hook in [`program/src`](program/src), then deploy your own copy and launch a token with it:

```bash
docker compose run --rm deployer
docker compose up -d --force-recreate
```

This needs 0.35 devnet SOL. You don't have to install Rust or the Solana tools, but the first run takes longer because it downloads them.

## Check it yourself

These links are from one test token on devnet:

| Claim | Open | Look for |
|---|---|---|
| Buying needs approval | [The buy](https://solscan.io/tx/8AqKpBkAY5WgB5AG2ytis4wEzVHgRxSFctYyAZeitE9TSry2wTvDpEjWhamvTSztSMrSjtautAmA3QWGRvYFEin?cluster=devnet) | #7 is the approval and #8 is the swap |
| Selling doesn't | [The sell](https://solscan.io/tx/484m2L8w4ZWEXUpmscVitXDEeBQxSNkmhnr9WKHcx5KJH4PGD5wqww7aGAfjHes6gmCEaXWy7f59vx3x6BevGJkX?cluster=devnet) | The seller is the only signer |
| The hook goes away when the curve fills | [The token](https://explorer.solana.com/address/4RuQKpQgP1hfswaHChUjXJrVD1VCCEn2rsL4V1CG7wH6/token-extensions?cluster=devnet#transferHook) | `programId` and `authority` are both NULL |

The buy is larger than 5% of the supply because this test token had a 35% cap.

**Run the whole test yourself.** This launches a small token, tries all four rejections, fills the curve and checks that the hook is gone. It needs the Node setup above and 0.35 devnet SOL.

```bash
npm run demo:e2e
```

| Error | What was tried |
|---|---|
| 7007 | A buy without approval |
| 7008 | A buy with a fake approval |
| 7009 | A buy over the wallet cap |
| 7010 | A transfer to another wallet while the curve is live |

**See the hook disappear from your own token.** This fills the curve of the token you launched and moves it to a normal Meteora pool. It needs 0.7 devnet SOL and works with the default 5% cap, a higher one or no cap. You can't undo it, and the page can't buy that token any more.

```bash
npm run graduate:devnet
```

<details>
<summary><b>Check that the deployed hook is the code in this repo</b></summary>

Build the hook, download the one on devnet and compare them. The two hashes should match. You need the Solana CLI for the download.

```bash
docker compose run --rm deployer build-only
solana program dump 5ZLjpVHNyzMZCX7mLyaaQq6BTEAQ6dSSBkYsQKQcTVMX hook.so -u devnet
sha256sum hook.so program/target/deploy/whitelisted_dbc_hook.so
```

</details>

## Before a real launch

- **Deploy your own hook and lock it.** The shared devnet one can still be changed by the wallet that deployed it.
- **Use your own check.** The demo list is public, and it resets when the server restarts.
- **Keep the signing key safe.** If it leaks, anyone can approve themselves, and you can't replace it after launch.
- **Keep the server running.** If it goes down, buying stops. Selling still works.
- **Remember the cap is per wallet.** One person with three approved wallets gets three caps.

## What's in the repo

| Folder | What it does |
|---|---|
| [`program/`](program) | The transfer hook, in Rust |
| [`server/`](server) | Keeps the list and signs approved buys |
| [`web/`](web) | The page |
| [`scripts/`](scripts) | Launches and tests on devnet |
| [`docker/`](docker) | The same steps in containers |

Run all tests and builds with `npm run check:all`. Using a coding agent? Point it at [`AGENTS.md`](AGENTS.md).

## License

[MIT](LICENSE)
