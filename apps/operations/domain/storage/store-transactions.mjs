// Read/modify/CAS with no write for a genuinely unchanged persisted document.
// Compare against the raw row, so read-time migrations still get persisted.
export async function transactStore(read, write, mutate) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const { revision, value, persisted } = await read();
    const result = await mutate(value);
    const serialized = JSON.stringify(value);
    if (revision >= 0 && serialized === persisted)
      return { result, value, revision };
    if (await write(revision, serialized))
      return { result, value, revision: revision + 1 };
  }
  throw new Error('다른 기기에서 변경 중이에요. 잠시 후 다시 눌러 주세요.');
}
