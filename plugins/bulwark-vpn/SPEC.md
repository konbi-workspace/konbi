# VPN: specification

**Goal.** A person browses with the server's address: they add their phone or computer, scan a
code in the WireGuard app, and are connected. Chosen over Headscale and NetBird on 2026-12-10.

1. **Who.** Members of the team (LLDAP group). Who leaves it is cut off within a minute (WG
   Portal reads the directory); who comes back gets their devices back.
2. **Devices.** At most 10 a person, each with its own key. Add, set up again (code and file),
   remove. The last connection and the data moved are shown.
3. **Administrators** (`lldap_admin`) see and remove everyone's devices; they can't read
   another person's configuration.
4. **Traffic.** Everything goes through the tunnel (IPv4). IPv6 is taken into the tunnel and
   refused there. Devices reach the internet only: not the stack, not each other, and not
   other mail servers (port 25).
5. **Parts.** This plugin → Bulwark's proxy → `vpn-service` → WG Portal's API. WG Portal has no
   public page; only UDP 51820 is open.
6. **Advertising.** AdGuard Home answers the devices' names. Each person turns blocking on (the
   default) or off for all their devices. Administrators keep the sites never blocked. No log of
   queries is kept; the counts shown are the server's, over 24 hours.
7. **Not in this version.** IPv6 to the internet, choosing which traffic goes through, access
   to anything private, renaming or pausing a device.
