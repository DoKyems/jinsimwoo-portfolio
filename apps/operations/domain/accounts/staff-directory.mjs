import { isMaleStaff } from './access.mjs';

const sections = [
  ['manager', '조장'],
  ['male_staff', '남직원'],
  ['employee', '직원'],
  ['newcomer', '신입'],
  ['operations', '운영 계정'],
  ['disabled', '비활성'],
];

export function staffSections(users, query = '') {
  const groups = new Map(sections.map(([key]) => [key, []]));
  const text = query.normalize('NFKC').trim();
  const digits = text.replace(/\D/g, '');
  for (const user of users) {
    if (user.role === 'owner') continue;
    if (
      text &&
      !user.name.normalize('NFKC').includes(text) &&
      !(digits && String(user.phone || '').includes(digits))
    )
      continue;
    const key = user.disabled
      ? 'disabled'
      : isMaleStaff(user)
        ? 'male_staff'
        : user.role;
    (groups.get(key) || groups.get('operations')).push(user);
  }
  return sections
    .map(([key, label]) => ({
      key,
      label,
      people: groups
        .get(key)
        .sort(
          (a, b) =>
            a.name.localeCompare(b.name, 'ko') || a.id.localeCompare(b.id),
        ),
    }))
    .filter((group) => group.people.length);
}
