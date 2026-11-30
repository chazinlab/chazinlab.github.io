/**
 * How people are placed and labelled on the People page: members by role, then last name, with initials standing in
 * for a missing photo; alumni by last name.
 */

/**
 * The words of a name, without a suffix or a bracketed nickname:
 * "Elwood Mullins, Ph.D." → ["Elwood", "Mullins"]; "Yongseok (Sam) Cho" → ["Yongseok", "Cho"]
 * @param {string} name
 */
const nameWords = (name) =>
  name
    .split(',')[0]
    .replace(/\(.*?\)/g, ' ')
    .trim()
    .split(/\s+/);

/** First letter of the first and last names: "Walter J. Chazin" → "WC" */
function initials(name) {
  const letters = nameWords(name).flatMap((word) => word.match(/\p{L}/u) ?? []);
  return letters.length > 1 ? letters[0] + letters.at(-1) : letters.join('');
}

/** Sort comparator: by last name, then by the whole name. */
const byLastName = (a, b) =>
  nameWords(a.name).at(-1).localeCompare(nameWords(b.name).at(-1), 'en') || a.name.localeCompare(b.name, 'en');

/**
 * Members in the order of their roles in `roles` (content/people/roles.yaml), then by last name; each with their initials.
 * @template {{ name: string, role: string }} M
 * @param {readonly M[]} members
 * @param {readonly string[]} roles
 * @returns {(M & { initials: string })[]}
 */
export function orderMembers(members, roles) {
  return members
    .toSorted((a, b) => roles.indexOf(a.role) - roles.indexOf(b.role) || byLastName(a, b))
    .map((member) => ({ ...member, initials: initials(member.name) }));
}

/**
 * Alumni by last name.
 * @template {{ name: string }} A
 * @param {readonly A[]} alumni
 * @returns {A[]}
 */
export const orderAlumni = (alumni) => alumni.toSorted(byLastName);
