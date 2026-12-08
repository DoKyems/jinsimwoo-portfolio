import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const path = new URL('../.dev.vars', import.meta.url);
const secret = randomBytes(32).toString('hex');
try {
  await writeFile(path, [
    'BOOTSTRAP_SECRET=' + secret,
    'EMPLOYEE_DATA_KEY=' + randomBytes(32).toString('base64'),
    'APP_ORIGIN=http://localhost:3000',
    '',
  ].join('\n'), { flag: 'wx', mode: 0o600 });
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
}
const vars = await readFile(path, 'utf8');
const setup = vars.match(/^BOOTSTRAP_SECRET=(.+)$/m)?.[1]?.trim();
if (!setup) throw new Error('기존 .dev.vars의 BOOTSTRAP_SECRET 항목을 확인하세요.');
console.log('이 기기의 최초 설정 주소: http://localhost:3000/#setup=' + encodeURIComponent(setup));
