export const webBrowserLauncher='/usr/local/libexec/yed1z-public-browser.mjs';
export const webBrowserProfilePath='/etc/apparmor.d/yed1z-public-browser';
export const webBrowserConfigPath='/etc/yed1z/web-browser.json';
export const webBrowserDirectory='/opt/yed1z/web-browser';

/** Entry has no namespace/capability or writable executable mappings. Only the
 * fixed child crosses into the sandbox profile, after environment sanitization. */
export function webBrowserProfile(envExecutable:string):string {
    if(!/^\/usr\/[a-zA-Z0-9_./-]+$/u.test(envExecutable)||envExecutable.includes('..'))throw new Error('Untrusted env interpreter path.');
    return `abi <abi/5.0>,
include <tunables/global>
profile yed1z-public-browser ${webBrowserLauncher} flags=(attach_disconnected,mediate_deleted) {
  ${webBrowserLauncher} r,
  ${webBrowserConfigPath} r,
  ${envExecutable} rix,
  /usr/bin/node mrix,
  /usr/bin/bwrap rCx -> sandbox,
  /usr/lib/** mr,
  /usr/lib64/** mr,
  /usr/share/coreutils/locales/** r,
  /usr/share/nodejs/{acorn,acorn-walk,cjs-module-lexer,minimatch,undici}/** r,
  /etc/ssl/openssl.cnf r,
  /etc/ld.so.cache r,
  /etc/localtime r,
  /opt/yed1z/web-browser/{,chrome} r,
  /proc/** r,
  /sys/fs/cgroup/user.slice/**/memory.{high,max} r,
  /tmp/ r,
  /dev/{null,zero,urandom,random} rw,
  # Node classifies inherited CDP descriptors without connecting a socket.
  unix (getattr) type=stream,
  /{,usr/,usr/bin/,usr/local/,usr/local/libexec/,usr/lib/,usr/lib64/,opt/,opt/yed1z/,etc/,etc/yed1z/,proc/} r,
  signal (send,receive) peer=yed1z-public-browser,
  signal (send,receive) peer=yed1z-public-browser//sandbox,
  signal (receive) peer=unconfined,
  ptrace (readby,tracedby) peer=unconfined,

  profile sandbox flags=(attach_disconnected,mediate_deleted) {
    # Filesystem visibility is the mandatory bwrap mount namespace. No host
    # command can execute in this child profile: these paths exist only inside it.
    /{**,} rwlkm,
    /runtime/prlimit ix,
    /browser/chrome ix,
    /browser/chrome_crashpad_handler ix,
    capability chown,
    capability dac_override,
    capability fowner,
    capability setgid,
    capability setuid,
    capability setpcap,
    capability sys_admin,
    capability sys_chroot,
    capability net_admin,
    # Bubblewrap resolves /proc/<pid>/ns and configures only its new loopback.
    capability sys_ptrace,
    network netlink raw,
    network unix,
    network inet dgram,
    network inet6 dgram,
    unix,
    ptrace (read,trace) peer=yed1z-public-browser//sandbox,
    ptrace (readby,tracedby) peer=unconfined,
    signal (send,receive) peer=yed1z-public-browser//sandbox,
    signal (send,receive) peer=yed1z-public-browser,
    signal (receive) peer=unconfined,
    userns,
    mount,
    umount,
    pivot_root,
  }
}
`;
}
