import { isCalendarMember } from '../accounts/access.mjs';
import { defaultPlannedStart } from '../attendance/planned-start.mjs';

const normalize = (value) =>
  String(value || '')
    .normalize('NFKC')
    .trim();

/** Include an unfinished name field in the exact day being saved. */
export function calendarDraftWithName(draft, users, input, role) {
  const name = normalize(input);
  if (!name) return draft;
  if (name.length > 20 || /[\n\r\t]/.test(name))
    throw Error('이름은 줄바꿈 없이 20자 이내로 입력하세요.');
  if (!['newcomer', 'employee'].includes(role))
    throw Error('직원 등급을 확인하세요.');
  const user = users.find((candidate) => normalize(candidate.name) === name);
  if (user?.disabled) throw Error('비활성 계정은 추가할 수 없습니다.');
  if (user && !isCalendarMember(user))
    throw Error(
      '근무 스케줄에는 신입·직원·관리자·남직원만 추가할 수 있습니다.',
    );
  if (
    draft.guests.some((entry) => normalize(entry.name) === name) ||
    (user && draft.userIds.includes(user.id))
  )
    throw Error('이미 선택한 직원입니다.');
  if (draft.userIds.length + draft.guests.length >= 100)
    throw Error('하루 근무 인원은 100명까지 등록하세요.');
  return user
    ? {
        ...draft,
        userIds: [...draft.userIds, user.id],
        plannedStarts: {
          ...draft.plannedStarts,
          [user.id]: draft.plannedStarts[user.id] || defaultPlannedStart(user),
        },
      }
    : {
        ...draft,
        guests: [
          ...draft.guests,
          {
            id: crypto.randomUUID(),
            userId: null,
            name,
            role,
            plannedStart: defaultPlannedStart({ role }),
          },
        ],
      };
}

export function isCalendarNameSubmit(event) {
  // Safari can report isComposing=false on the Enter that commits Korean text.
  return event.key === 'Enter' && !event.isComposing && event.keyCode !== 229;
}
