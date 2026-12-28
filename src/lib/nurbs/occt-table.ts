/** Every OpenCascade operation by name.  Where two tables have one of the same name, the later table's is meant: it knows more. */
import { OPS } from './occt-ops';
import { MORE_OPS } from './occt-ops-2';
import { OPS_3 } from './occt-ops-3';
import { OPS_4 } from './occt-ops-4';
import { OPS_5 } from './occt-ops-5';
import { OPS_6 } from './occt-ops-6';

export const operationOf = (name: string): ((args: Record<string, unknown>) => unknown) | undefined => OPS_6[name] ?? OPS_5[name] ?? OPS_4[name] ?? OPS_3[name] ?? MORE_OPS[name] ?? OPS[name];
