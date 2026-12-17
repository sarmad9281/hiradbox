#!/usr/bin/env node

const [major, minor] = process.versions.node.split('.').map(Number);
const supported = major > 22 || (major === 22 && minor >= 12);

if (!supported) {
  console.error(
    `Unsupported Node.js ${process.versions.node}. HiradBox requires Node.js >=22.12.0 (see .nvmrc).`,
  );
  process.exitCode = 1;
}
