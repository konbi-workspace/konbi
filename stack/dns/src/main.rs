// konbi-dns: writes (or lists) the A records of a konbi stack.
//
//   konbi-dns <zone> <ipv4> <name>...        names are relative to the zone ("mail", "auth", "@" for the zone)
//
// The provider is the one Stalwart's own DNS management speaks to, through the same library
// (dns-update, Stalwart Labs, Apache-2.0 OR MIT). Settings come from the environment:
//   DNS_PROVIDER   cloudflare, hetzner, gandi, desec, ... (see PROVIDERS below), or "none" to print a zone file
//   DNS_TOKEN      the one secret that most providers ask for
//   DNS_KEY, DNS_SECRET, DNS_CONSUMER_KEY, DNS_ENDPOINT   for the providers that ask for more
//   DNS_TTL        seconds, default 300
// A record already at a name is replaced by the new address; nothing else in the zone is touched.
use dns_update::{DnsRecord, DnsRecordType, DnsUpdater};
use std::{env, net::Ipv4Addr, process::exit, time::Duration};

const T: Option<Duration> = Some(Duration::from_secs(30));

fn var(name: &str) -> Result<String, String> {
    env::var(name).ok().filter(|v| !v.is_empty()).ok_or_else(|| format!("{name} is not set"))
}

fn updater(provider: &str) -> Result<DnsUpdater, String> {
    let e = |r: dns_update::Result<DnsUpdater>| r.map_err(|e| e.to_string());
    Ok(match provider {
        // one token
        "cloudflare" => e(DnsUpdater::new_cloudflare(var("DNS_TOKEN")?, T))?,
        "digitalocean" => e(DnsUpdater::new_digitalocean(var("DNS_TOKEN")?, T))?,
        "desec" => e(DnsUpdater::new_desec(var("DNS_TOKEN")?, T))?,
        "bunny" => e(DnsUpdater::new_bunny(var("DNS_TOKEN")?, T))?,
        "linode" => e(DnsUpdater::new_linode(var("DNS_TOKEN")?, T))?,
        "gandi" => e(DnsUpdater::new_gandiv5(var("DNS_TOKEN")?, T))?,
        "hetzner" => e(DnsUpdater::new_hetzner(var("DNS_TOKEN")?, T))?,
        "vultr" => e(DnsUpdater::new_vultr(var("DNS_TOKEN")?, T))?,
        "scaleway" => e(DnsUpdater::new_scaleway(var("DNS_TOKEN")?, T))?,
        "gcore" => e(DnsUpdater::new_gcore(var("DNS_TOKEN")?, T))?,
        "ionos" => e(DnsUpdater::new_ionos(var("DNS_TOKEN")?, T))?,
        "ionos-cloud" => e(DnsUpdater::new_ionos_cloud(var("DNS_TOKEN")?, T))?,
        "infomaniak" => e(DnsUpdater::new_infomaniak(var("DNS_TOKEN")?, T))?,
        "ns1" => e(DnsUpdater::new_ns1(var("DNS_TOKEN")?, T))?,
        "netlify" => e(DnsUpdater::new_netlify(var("DNS_TOKEN")?, T))?,
        "dreamhost" => e(DnsUpdater::new_dreamhost(var("DNS_TOKEN")?, T))?,
        "hostinger" => e(DnsUpdater::new_hostinger(var("DNS_TOKEN")?, T))?,
        "hostingde" => e(DnsUpdater::new_hostingde(var("DNS_TOKEN")?, T))?,
        "arvancloud" => e(DnsUpdater::new_arvancloud(var("DNS_TOKEN")?, T))?,
        "safedns" => e(DnsUpdater::new_safedns(var("DNS_TOKEN")?, T))?,
        "namesilo" => e(DnsUpdater::new_namesilo(var("DNS_TOKEN")?, T))?,
        "netcup" => e(DnsUpdater::new_netcup_rest(var("DNS_TOKEN")?, T))?,
        "dynu" => e(DnsUpdater::new_dynu(var("DNS_TOKEN")?, T))?,
        "wedos" => e(DnsUpdater::new_wedos(var("DNS_TOKEN")?, T))?,
        "regfish" => e(DnsUpdater::new_regfish(var("DNS_TOKEN")?, T))?,
        // key + secret
        "porkbun" => e(DnsUpdater::new_porkbun(var("DNS_KEY")?, var("DNS_SECRET")?, T))?,
        "godaddy" => e(DnsUpdater::new_godaddy(var("DNS_KEY")?, var("DNS_SECRET")?, T))?,
        // OVH: application key, application secret, consumer key, endpoint
        "ovh" => {
            use dns_update::providers::ovh::OvhEndpoint as O;
            let endpoint = match env::var("DNS_ENDPOINT").unwrap_or_else(|_| "ovh-eu".into()).as_str() {
                "ovh-eu" => O::OvhEu, "ovh-ca" => O::OvhCa, "ovh-us" => O::OvhUs,
                "kimsufi-eu" => O::KimsufiEu, "kimsufi-ca" => O::KimsufiCa,
                "soyoustart-eu" => O::SoyoustartEu, "soyoustart-ca" => O::SoyoustartCa,
                other => return Err(format!("DNS_ENDPOINT {other}: ovh-eu, ovh-ca, ovh-us, kimsufi-eu, kimsufi-ca, soyoustart-eu or soyoustart-ca")),
            };
            e(DnsUpdater::new_ovh(var("DNS_KEY")?, var("DNS_SECRET")?, var("DNS_CONSUMER_KEY")?, endpoint, T))?
        }
        other => return Err(format!("provider \"{other}\" is not wired in konbi-dns (the zone can still be printed with DNS_PROVIDER=none)")),
    })
}

#[tokio::main(flavor = "current_thread")]
async fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.len() < 3 || args[0] == "-h" || args[0] == "--help" {
        eprintln!("usage: konbi-dns <zone> <ipv4> <name>...   (names relative to the zone; @ is the zone itself)");
        exit(2);
    }
    let zone = args[0].trim_end_matches('.').to_lowercase();
    let ip: Ipv4Addr = args[1].parse().unwrap_or_else(|_| { eprintln!("{} is not an IPv4 address", args[1]); exit(2) });
    let ttl: u32 = env::var("DNS_TTL").ok().and_then(|v| v.parse().ok()).unwrap_or(300);
    let fqdn = |n: &str| if n == "@" { zone.clone() } else { format!("{n}.{zone}") };
    let provider = env::var("DNS_PROVIDER").unwrap_or_else(|_| "none".into()).to_lowercase();

    if provider == "none" {
        println!("; zone {zone}");
        for n in &args[2..] { println!("{}.\t{ttl}\tIN\tA\t{ip}", fqdn(n)); }
        return;
    }
    let up = updater(&provider).unwrap_or_else(|m| { eprintln!("konbi-dns: {m}"); exit(1) });
    let mut failed = 0;
    for n in &args[2..] {
        let name = fqdn(n);
        match up.set_rrset(name.as_str(), DnsRecordType::A, ttl, vec![DnsRecord::A(ip)], zone.as_str()).await {
            Ok(()) => println!("{name}  A  {ip}  ok"),
            Err(err) => { failed += 1; eprintln!("{name}  A  {ip}  FAILED: {err}"); }
        }
    }
    if failed > 0 { exit(1) }
}
