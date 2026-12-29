import net from 'node:net'

/**
 * Which addresses are this machine or the network it is on (C7).
 *
 * moho's main process fetches links that strangers send. One that leads to a
 * router, a printer or a service on this computer would be asked by a program
 * those trust for where it runs. Judged on the address that is connected to:
 * a name can say anything, and something else a second later.
 */
const NOT_PUBLIC = new net.BlockList()
for (const [address, bits] of [
  ['0.0.0.0', 8], // this network; on Linux 0.0.0.0 is this machine
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // shared by a provider's customers, and Tailscale's
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local, where cloud machines keep their credentials
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24], // examples
  ['192.168.0.0', 16],
  ['198.51.100.0', 24], // examples
  ['203.0.113.0', 24], // examples
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4] // reserved, and broadcast
  // Not 198.18.0.0/15, set aside for measuring: proxy tools (Clash and its kin) answer every name with an address
  // from it, and refusing those would refuse everything for the people who use them.
] as const) {
  NOT_PUBLIC.addSubnet(address, bits, 'ipv4')
}
for (const [address, bits] of [
  ['::', 96], // unspecified, loopback, and the old way of writing an IPv4 address
  ['64:ff9b:1::', 48], // a network's own way to IPv4
  ['100::', 64], // discard
  ['2001::', 23], // protocol assignments, Teredo with them
  ['2001:db8::', 32], // examples
  ['3fff::', 20], // examples
  ['fc00::', 7], // private
  ['fe80::', 10], // link-local
  ['fec0::', 10], // private, the old way
  ['ff00::', 8] // multicast
] as const) {
  NOT_PUBLIC.addSubnet(address, bits, 'ipv6')
}

/** The eight groups of an IPv6 address, or null. */
function groupsOf(ip: string): number[] | null {
  let text = ip
  const v4 = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip)
  if (v4) {
    const [a, b, c, d] = v4.slice(2).map(Number)
    text = `${v4[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }
  const [head, tail] = text.split('::')
  const read = (s: string | undefined): number[] => (s ? s.split(':').map((g) => parseInt(g, 16)) : [])
  const start = read(head)
  const end = read(tail)
  const groups = tail === undefined ? start : [...start, ...Array<number>(Math.max(0, 8 - start.length - end.length)).fill(0), ...end]
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff) ? groups : null
}

/** The IPv4 address an IPv6 one stands for, where it is one that does: mapped, translated (NAT64) or 6to4. */
function v4Within(groups: number[]): string | null {
  const dotted = (hi: number, lo: number): string => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) return dotted(groups[6], groups[7])
  if (groups[0] === 0x64 && groups[1] === 0xff9b && groups.slice(2, 6).every((g) => g === 0)) return dotted(groups[6], groups[7])
  if (groups[0] === 0x2002) return dotted(groups[1], groups[2])
  return null
}

/** Whether an address is not one out on the internet. What is not an address at all is not one either. */
export function privateAddress(address: string): boolean {
  const ip = address.replace(/^\[|\]$/g, '').replace(/%.*$/, '')
  if (net.isIPv4(ip)) return NOT_PUBLIC.check(ip, 'ipv4')
  if (!net.isIPv6(ip)) return true
  const groups = groupsOf(ip)
  if (!groups) return true
  const v4 = v4Within(groups)
  return v4 ? NOT_PUBLIC.check(v4, 'ipv4') : NOT_PUBLIC.check(ip, 'ipv6')
}

/** A host as it is compared: small letters, no brackets, no dot at the end. */
export const plainHost = (host: string): string => host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')

/**
 * Whether a host says by its name alone that it is here: an address, or one of the names that are only ever answered
 * on this machine or its network. For a request that goes through a proxy, which looks names up out of sight.
 */
export function privateByName(host: string): boolean {
  const h = plainHost(host)
  if (net.isIP(h.replace(/%.*$/, ''))) return privateAddress(h)
  return !h.includes('.') || /\.(localhost|local|lan|home|internal|intranet|home\.arpa)$/.test(h)
}

/** A server one of the person's accounts is on, as the daemon names it. */
export interface AccountServer {
  host: string
  /** Given where the service has a web address; null where its files are on some other port of the host. */
  port: number | null
}

/**
 * Whether a host and port belong to one of those servers. A server at home is on the person's own network, and its
 * pictures must load. Files are often on another port or a name below the server's, so both are taken; on this very
 * machine only a port that was given is, as everything else here is not the server's (a bouncer here gives none).
 */
export function isAccountServer(host: string, port: number, servers: readonly AccountServer[]): boolean {
  const h = plainHost(host)
  return servers.some((s) => {
    const server = plainHost(s.host)
    if (!server) return false
    const here = server === 'localhost' || (net.isIP(server) !== 0 && /^(127\.|::1$)/.test(server))
    if (h === server) return here ? s.port === port : true
    return !here && net.isIP(server) === 0 && server.includes('.') && h.endsWith(`.${server}`)
  })
}

/** The servers of the person's own accounts. None when the daemon does not say. */
export async function accountServers(request: (method: string, params?: Record<string, unknown>) => Promise<unknown>): Promise<AccountServer[]> {
  try {
    const list = await request('accountServers', {})
    if (!Array.isArray(list)) return []
    return list.filter((s): s is AccountServer => !!s && typeof s.host === 'string' && (s.port === null || Number.isInteger(s.port)))
  } catch {
    return []
  }
}
