import type { ModelObject } from '../../../src/lib/nurbs/model';
import { desk } from '../helpers';
import { both, type Case, c, count, refused, said, selected, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
/** A model of a box and a line, as a file to lend. */
async function modelFile(name: string, lines: readonly string[] = ['Box 0,0,0 10,10,0 5', 'Line 0,0,0 20,0,0']): Promise<File> {
  const other = desk();
  await other.type(...lines);
  return new File([JSON.stringify(other.session.doc)], name);
}
/** Hands the session files, in the order they will be asked for. */
const withModels = (k: Case, ...files: [string, (readonly string[])?][]): Case => ({
  ...k,
  before: async (d) => {
    for (const [name, lines] of files) d.host.files.push(await modelFile(name, lines));
  },
});
const lentObjects = (d: D): ModelObject[] => d.objects().filter((o) => o.ref);

export const WORKSESSION_CASES: readonly Case[] = [
  withModels(
    c(
      'Worksession',
      'Worksession Attach',
      both(
        said(/base is lent to this model: 2 objects on \d layers?\. They can be snapped to and measured, not changed\./),
        where(
          (d) =>
            lentObjects(d).length === 2 &&
            lentObjects(d).every((o) => o.ref === 'base' && o.layer.startsWith('base :: ')) &&
            d.session.doc.attached?.[0]?.name === 'base' &&
            d.session.doc.layers.some((l) => l.name.startsWith('base :: ')),
        ),
      ),
      ['Sphere 50,0,0 3'],
    ),
    ['base.nurbs.json'],
  ),
  // What is lent is not changed: moved, it stays; deleted, it stays.
  withModels(
    c(
      'Worksession',
      ['Worksession Attach', 'Move all Enter 0,0,0 100,0,0', 'SelAll', 'Delete'],
      both(
        said(/2 objects are lent from another model and stay as they are \(Worksession\)\./),
        said(/2 objects are lent from another model and stay \(Worksession Detach takes a lent model away\)\./),
        where((d) => lentObjects(d).length === 2 && d.objects('brep').filter((o) => !o.ref).length === 0 && (lentObjects(d).find((o) => o.curve)?.curve?.points[0]?.[0] ?? 1) === 0),
      ),
      ['Sphere 50,0,0 3'],
    ),
    ['base.nurbs.json'],
  ),
  // The same file lent twice goes under a second name.
  withModels(
    c('Worksession', ['Worksession Attach', 'Worksession Attach', 'Worksession List'], both(said(/base: 2 objects\./), said(/base 2: 2 objects\./))),
    ['base.nurbs.json'],
    ['base.nurbs.json'],
  ),
  c('Worksession', 'Worksession List', said(/No model is lent to this one\. Worksession Attach lends one\./)),
  // Read again from a file that now holds three objects.
  withModels(
    c(
      'Worksession',
      ['Worksession Attach', 'Worksession Refresh base'],
      both(
        said(/base read again: 3 objects\./),
        where((d) => lentObjects(d).length === 3 && d.session.doc.attached?.length === 1),
      ),
    ),
    ['base.nurbs.json'],
    ['base.nurbs.json', ['Box 0,0,0 10,10,0 5', 'Line 0,0,0 20,0,0', 'Circle 0,0,0 4']],
  ),
  withModels(
    c(
      'Worksession',
      ['Worksession Attach', 'Worksession Detach base'],
      both(
        said(/base is no longer lent: 2 objects taken away\./),
        where((d) => lentObjects(d).length === 0 && d.objects().length === 1 && (d.session.doc.attached ?? []).length === 0 && !d.session.doc.layers.some((l) => l.name.startsWith('base :: '))),
      ),
      ['Sphere 50,0,0 3'],
    ),
    ['base.nurbs.json'],
  ),
  // Bound, its objects are this model's own, and can be moved.
  withModels(
    c(
      'Worksession',
      ['Worksession Attach', 'Worksession Bind base', 'Move all Enter 0,0,0 100,0,0'],
      both(
        said(/2 objects of base now belong to this model, and can be changed\./),
        where((d) => lentObjects(d).length === 0 && d.objects().length === 2 && d.objects('curve')[0]?.curve?.points[0]?.[0] === 100),
      ),
    ),
    ['base.nurbs.json'],
  ),
  withModels(
    c(
      'Worksession',
      ['Worksession Attach', 'Worksession Hide base'],
      where((d) => d.session.doc.attached?.[0]?.hidden === true && d.session.doc.layers.filter((l) => l.name.startsWith('base :: ')).every((l) => l.hidden === true)),
    ),
    ['base.nurbs.json'],
  ),
  withModels(
    c(
      'Worksession',
      ['Worksession Attach', 'Worksession Hide base', 'Worksession Show base'],
      where((d) => d.session.doc.attached?.[0]?.hidden === undefined && d.session.doc.layers.filter((l) => l.name.startsWith('base :: ')).every((l) => !l.hidden)),
    ),
    ['base.nurbs.json'],
  ),
  withModels(refused('Worksession', ['Worksession Attach', 'Worksession Detach other'], /No model called other is lent to this one\. There are: base\./), ['base.nurbs.json']),
  refused('Worksession', 'Worksession Detach base', /No model is lent to this one\. Worksession Attach lends one\./),
  withModels(
    c(
      'PurgeRefObjects',
      ['Worksession Attach', 'Worksession Attach', 'PurgeRefObjects'],
      both(
        said(/2 lent models taken away: 4 objects\./),
        count(undefined, 1),
        where((d) => d.session.doc.attached === undefined),
      ),
      ['Sphere 50,0,0 3'],
    ),
    ['base.nurbs.json'],
    ['base.nurbs.json'],
  ),
  // Only what touches the box is shown; a lent model read anew is cut the same way, and taking it away takes all of it.
  withModels(
    c(
      'LimitReferenceModel',
      ['Worksession Attach', 'LimitReferenceModel Box -1,-1,0 1,1,0', 'Worksession Refresh base', 'LimitReferenceModel Off', 'LimitReferenceModel Box 100,100,0 101,101,0', 'Worksession Detach base'],
      both(
        said(/1 lent object shown, 1 kept aside\./),
        said(/All of the lent models is shown: 1 object brought back\./),
        said(/0 lent objects shown, 2 kept aside\./),
        where((d) => d.objects().length === 1 && d.session.doc.refLimit?.aside.length === 0),
      ),
      ['Sphere 50,0,0 3'],
    ),
    ['base.nurbs.json', ['Box 0,0,0 10,10,0 5', 'Line 60,0,0 80,0,0']],
    ['base.nurbs.json', ['Box 0,0,0 10,10,0 5', 'Line 60,0,0 80,0,0']],
  ),
  withModels(
    c(
      'LimitReferenceModel',
      ['Worksession Attach', 'LimitReferenceModel NearObjects #1 Enter 5', 'Worksession Bind base'],
      where((d) => d.objects().length === 3 && d.objects().every((o) => !o.ref) && d.session.doc.refLimit?.aside.length === 0),
      ['Sphere 50,0,0 3'],
    ),
    ['base.nurbs.json', ['Box 0,0,0 10,10,0 5', 'Line 54,0,0 80,0,0']],
  ),
  refused('LimitReferenceModel', 'LimitReferenceModel Off', /No model is lent to this one/),
  c('PurgeRefObjects', 'PurgeRefObjects', said(/No model is lent to this one\./)),
  withModels(c('SelRefObject', ['Worksession Attach', 'SelNone', 'SelRefObject'], selected(2), ['Sphere 50,0,0 3']), ['base.nurbs.json']),
];
