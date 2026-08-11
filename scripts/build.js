import { cp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

const root = process.cwd();
const output = join(root, 'dist');

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const file of ['index.html', 'styles.css', 'app.js']) {
  await cp(join(root, file), join(output, file));
}
await cp(join(root, 'public'), join(output, 'public'), { recursive: true });
console.log('Static files built to dist');
