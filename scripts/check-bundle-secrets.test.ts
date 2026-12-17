import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findSecrets, scanDirs } from './check-bundle-secrets.mjs';

// Built from parts so this file does not itself contain a secret-shaped string.
const stellarSecret = 'SA' + 'B'.repeat(54);
const awsKey = 'AKIA' + 'A'.repeat(16);

describe('findSecrets', () => {
  it('finds a Stellar secret key', () => expect(findSecrets(`const k="${stellarSecret}"`)).toEqual(['Stellar secret key']));
  it('finds an AWS key id', () => expect(findSecrets(awsKey)).toEqual(['AWS access key id']));
  it('finds a private key block', () => expect(findSecrets('-----BEGIN PRIVATE KEY-----')).toEqual(['Private key block']));
  it('ignores a public Stellar address and ordinary code', () => {
    expect(findSecrets('G' + 'A'.repeat(55))).toEqual([]);
    expect(findSecrets('function a(){return "hello world"}')).toEqual([]);
  });
  it('never returns the secret itself', () => expect(JSON.stringify(findSecrets(stellarSecret))).not.toContain(stellarSecret));
});

describe('scanDirs', () => {
  it('reports files that contain a secret and passes clean ones', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-'));
    fs.writeFileSync(path.join(dir, 'clean.js'), 'console.log(1)');
    fs.writeFileSync(path.join(dir, 'leak.js'), `x="${awsKey}"`);
    const hits = scanDirs([dir]);
    expect(hits).toHaveLength(1);
    expect(hits[0].file).toContain('leak.js');
  });
  it('throws when the build output is missing', () => expect(() => scanDirs(['/no/such/dir'])).toThrow(/Run the build first/));
});
