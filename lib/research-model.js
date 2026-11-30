/**
 * How the Research page is put together: themes in order, each with its projects in order and every project's key
 * papers. `Summary` and `Description` (rendered Markdown), `figure` and `edit` (the Editor's key) pass through untouched.
 */
import { itemFile } from './content.js';

/** Sort comparator for things with an `order` setting: 1 comes first. */
const byOrder = (a, b) => a.order - b.order;

/**
 * Themes in `order`, each with its projects in `order`.
 * @param {readonly { id: string, name: string, order: number, Summary: unknown }[]} themes  `id` is the file name
 * @param {readonly { id: string, theme: string, order: number, title: string, figure?: unknown, caption: string,
 *   Description: unknown, keyPapers: readonly string[] }[]} projects  `theme` is its theme's file name
 * @param {import('./publications-model.js').FindByPmid} findPapers
 */
export function assembleThemes(themes, projects, findPapers) {
  return themes.toSorted(byOrder).map(({ id, name, Summary, edit }) => ({
    id,
    name,
    Summary,
    edit,
    projects: projects
      .filter((project) => project.theme === id)
      .toSorted(byOrder)
      .map(({ title, figure, caption, Description, keyPapers, id: projectId, edit }) => ({
        id: projectId,
        edit,
        title,
        figure,
        caption,
        Description,
        keyPapers: findPapers(keyPapers, `keyPapers in ${itemFile('project', projectId)}`),
      })),
  }));
}
