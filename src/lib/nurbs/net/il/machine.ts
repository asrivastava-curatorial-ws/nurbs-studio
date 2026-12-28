/** A machine for plugins, with the app's own types of .NET and Rhino at hand. */
import { ALL_GEOMETRY } from '../all';
import { DISK_TYPES } from '../disk';
import { type HostType, systemTypes } from '../runtime';
import { DYNAMIC_SPECIALS, DYNAMIC_TYPES } from './dynamic';
import { Glue, type Special } from './glue';
import { JSON_SPECIALS, JSON_TYPES } from './json';
import { MORE, SPECIALS } from './system';
import { Universe } from './types';
import { Vm } from './vm';

export function machine(print: (s: string) => void, more: readonly HostType[] = [], specials: Readonly<Record<string, Special>> = {}, roots: Readonly<Record<string, readonly string[]>> = {}): Vm {
  const u = new Universe([
    ...systemTypes(
      () => Date.now(),
      (s) => print(`${s}\n`),
    ),
    ...ALL_GEOMETRY,
    ...MORE,
    ...DISK_TYPES,
    ...JSON_TYPES,
    ...DYNAMIC_TYPES,
    ...more,
  ]);
  const vm = new Vm(u);
  new Glue(vm, u, { ...SPECIALS(print), ...JSON_SPECIALS, ...DYNAMIC_SPECIALS, ...specials }, roots);
  return vm;
}
