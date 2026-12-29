// nginx.outer-proxies.sh writes nginx config from a setting a person types, and it decides whose
// word is taken for a visitor's address.
import { execFileSync } from 'child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'

const script = path.resolve(__dirname, '../../nginx.outer-proxies.sh')
const dirs: string[] = []
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

/** Runs it as the container does, with an nginx that accepts or refuses what it is shown. */
function start(value: string | undefined, { nginx = 0, before }: { nginx?: number; before?: string } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'lyftr-proxies-'))
  dirs.push(dir)
  writeFileSync(path.join(dir, 'nginx'), `#!/bin/sh\necho 'nginx: [emerg] said no' >&2\nexit ${nginx}\n`)
  chmodSync(path.join(dir, 'nginx'), 0o755)
  const conf = path.join(dir, 'outer-proxies.conf')
  if (before !== undefined) writeFileSync(conf, before)
  const env = { PATH: `${dir}:/usr/bin:/bin`, ...(value === undefined ? null : { OUTER_PROXY_ADDRESSES: value }) }
  let failed = ''
  try {
    execFileSync('sh', [script, conf], { env: env as unknown as NodeJS.ProcessEnv, stdio: 'pipe', cwd: dir })
  } catch (err) {
    failed = String((err as { stderr: Buffer }).stderr)
  }
  return { failed, conf: existsSync(conf) ? readFileSync(conf, 'utf8') : null }
}

const tail = 'real_ip_header X-Forwarded-For;\nreal_ip_recursive on;\n'

// The image is Linux; a Windows checkout has no sh to run it with.
;(process.platform === 'win32' ? describe.skip : describe)('the outer proxy setting', () => {
  it('is executable, and the image runs it at start', () => {
    expect(statSync(script).mode & 0o111).not.toBe(0)
    expect(readFileSync(path.resolve(__dirname, '../../Dockerfile.web'), 'utf8'))
      .toContain('COPY --chmod=0755 apps/app/nginx.outer-proxies.sh /docker-entrypoint.d/')
  })

  it.each([undefined, '', '   ', ' , ,'])('writes nothing for %p', (value) => {
    expect(start(value)).toEqual({ failed: '', conf: null })
  })

  it('takes away what an earlier start wrote', () => {
    expect(start('', { before: 'set_real_ip_from 10.0.0.1;\n' }).conf).toBeNull()
  })

  it('names one proxy', () => {
    expect(start('172.28.0.1')).toEqual({ failed: '', conf: `set_real_ip_from 172.28.0.1;\n${tail}` })
  })

  it('names several, addresses and ranges, IPv4 and IPv6', () => {
    const { conf } = start('172.28.0.1, 172.16.0.0/12,192.168.1.20/32\n2001:db8::1 fc00::/7, ::1, 2001:0db8:0:0:0:0:0:1, fe80::')
    expect(conf).toBe(['172.28.0.1', '172.16.0.0/12', '192.168.1.20/32', '2001:db8::1', 'fc00::/7', '::1', '2001:0db8:0:0:0:0:0:1', 'fe80::']
      .map((entry) => `set_real_ip_from ${entry};\n`).join('') + tail)
  })

  it.each([
    'proxy.local', 'caddy', 'unix:', 'cafe.de', 'bad.cafe:80', '10.0.0.1:8080', '256.0.0.1', '10.0.0', '10.0.0.1.2',
    '10.0.0.0/33', '10.0.0.0/', '10.0.0.0/8/8', '10.0.0.0/x', '10.0.0.0/0008', '/24', '2001:db8::/129', '*', '-1',
    '10.0.0.1;', '10.0.0.1;return', '10.0.0.1}', '$(id)', '`id`', '10.0.0.1#', '"10.0.0.1"',
    '10.0.0.1;\nload_module x;', '10.0.0.1, nonsense',
    '1::2::3', ':::', '1:::2', '12345::1', '1:2:3', '1:2:3:4:5:6:7:8:9', '::ffff:10.0.0.1',
  ])('stops the start on %p and writes nothing', (value) => {
    const { failed, conf } = start(value)
    expect(failed).toContain('lyftr: OUTER_PROXY_ADDRESSES:')
    expect(conf).toBeNull()
  })

  it.each(['0.0.0.0/0', '::/0', '1.2.3.4/0', '0.0.0.0/1', '128.0.0.0/1', '10.0.0.0/8', '172.0.0.0/11', '2000::/3', '10.0.0.1,0.0.0.0/0'])(
    'refuses %p, which would let a visitor choose their address', (value) => {
      const { failed, conf } = start(value)
      expect(failed).toContain('visitors could be among them')
      expect(conf).toBeNull()
    })

  it('stops the start, and leaves nothing, when nginx refuses the lines', () => {
    const { failed, conf } = start('10.0.0.1', { nginx: 1 })
    expect(failed).toContain('nginx does not accept it: nginx: [emerg] said no')
    expect(conf).toBeNull()
  })

  it.each(['docker-compose.yml', 'deploy/portainer/docker-compose.yml'])('reaches the web container in %s', (file) => {
    const compose = readFileSync(path.resolve(__dirname, '../../../..', file), 'utf8')
    const web = compose.slice(compose.indexOf('\n  frontend:'))
    expect(web).toContain('- OUTER_PROXY_ADDRESSES=${OUTER_PROXY_ADDRESSES:-}')
  })
})
