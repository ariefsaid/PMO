export function checkLoginTarget(target, pageUrl = target.href) {
  const local = ['localhost', '127.0.0.1'].includes(target.hostname);
  if (target.protocol !== 'https:' && !(local && target.protocol === 'http:')) {
    throw new Error('Sign-in requires HTTPS outside localhost');
  }
  if (new URL(pageUrl).origin !== target.origin) throw new Error('Unexpected login origin');
}
