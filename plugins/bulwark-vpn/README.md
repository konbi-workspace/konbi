# bulwark-vpn

VPN inside Bulwark (konbi): browse through your own server with WireGuard. In SECU, next to Vault.

It needs the konbi stack: `wg-portal` runs WireGuard, and `vpn-service` answers this plugin
(stack README, "VPN"). The webmail needs `vpn/service` in `PLUGIN_PROVISION`, with its own secret.

    npm ci && npm test && npm run package     # bulwark-vpn.zip

AGPL-3.0-only.
