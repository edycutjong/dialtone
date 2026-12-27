# Security

Dialtone runs on Stellar testnet only. The contracts have not been audited, and nothing here should guard real money.

To report a problem privately, use **Security → Report a vulnerability** on this repository. Please do not open a public issue for it.

What the design does and does not protect against is listed under "Honest limits" in the [README](README.md).

## Keys in the browser

The web demo keeps the keys of the testnet account it opens in the browser's own storage, in clear text. That is deliberate: a reload has to find the account, and the thief page shows the phone's key on purpose. The keys are made in that browser, guard only free test money, and are never sent to a server of ours, because there is none. Once the guardian switches to a passkey, the guardian's key is deleted. A real wallet should not store keys this way.
