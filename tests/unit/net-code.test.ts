/**
 * Compiled .NET code, run by the app's own machine: whole programs, whose words are compared with
 * what .NET says (fixtures/net/NAME.txt, written by .NET itself; see build.sh there).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { machine } from '../../src/lib/nurbs/net/il/machine';
import type { MethodInfo } from '../../src/lib/nurbs/net/il/types';
import { Stopped } from '../../src/lib/nurbs/net/il/vm';

const here = new URL('./fixtures/net/', import.meta.url);
const bytes = (name: string) => new Uint8Array(readFileSync(new URL(name, here)));

/** Runs a program from its Main, and gives the lines it writes and what it asked for that is not here. */
async function run(name: string): Promise<{ lines: string[]; missing: string[] }> {
  let said = '';
  const vm = machine((s) => {
    said += s;
  });
  const m = vm.u.add(bytes(name));
  const main = [...m.methods.values()].find((x) => x.name === 'Main') as MethodInfo;
  vm.ready(vm.u.layout(vm.u.make(main.type.name, [], { il: main.type })));
  await vm.call(vm.code(main, [], []), main.sig.params.length ? [[]] : []);
  return { lines: said.replace(/\n$/, '').split('\n'), missing: [...vm.u.missing] };
}
/** Numbers with a point to twelve digits: the last ones differ from one .NET to the next. */
const even = (s: string) => s.replace(/-?\d+\.\d{9,}(E[+-]\d+)?/g, (d) => String(Number(Number(d).toPrecision(12)))).replaceAll('∞', 'Infinity');

describe('compiled .NET code', () => {
  for (const [program, words] of [
    ['basics.exe', 'basics.txt'],
    ['basics-o.exe', 'basics.txt'],
    ['library.exe', 'library.txt'],
    ['library-o.exe', 'library.txt'],
    ['library-old.exe', 'library.txt'],
    ['loose.exe', 'loose.txt'],
    ['loose-o.exe', 'loose.txt'],
  ] as const)
    it(`says what .NET says: ${program}`, async () => {
      const { lines, missing } = await run(program);
      expect(lines.map(even)).toEqual(readFileSync(new URL(words, here), 'utf8').replace(/\n$/, '').split('\n').map(even));
      expect(missing).toEqual([]);
    });

  it('stops code that runs on for ever when it is told to', async () => {
    const vm = machine(() => undefined);
    const spin = [...vm.u.add(bytes('basics.exe')).methods.values()].find((x) => x.name === 'Spin') as MethodInfo;
    let looks = 0;
    vm.over = () => ++looks > 3;
    await expect(vm.call(vm.code(spin, [], []), [])).rejects.toBeInstanceOf(Stopped);
    expect(looks).toBe(4);
  });

  it('says of a file that is no .NET library what it is', () => {
    const vm = machine(() => undefined);
    expect(() => vm.u.add(new Uint8Array([1, 2, 3, 4]))).toThrow();
    expect(() => vm.u.add(new TextEncoder().encode('#!/bin/sh\necho no'))).toThrow();
  });
});
