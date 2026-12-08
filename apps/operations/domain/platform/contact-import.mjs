export function contactChoices(contacts) {
  const choices = [],
    seen = new Set();
  for (const contact of contacts || []) {
    const name = String(
      Array.isArray(contact.name) ? contact.name[0] || '' : contact.name || '',
    )
      .normalize('NFKC')
      .replace(/[\r\n\t]/g, ' ')
      .trim()
      .slice(0, 40);
    for (const tel of Array.isArray(contact.tel)
      ? contact.tel
      : [contact.tel]) {
      const phone = String(tel || '')
        .replace(/^tel:/i, '')
        .split(/;ext=|[,;]/i)[0]
        .replace(/[\s().-]/g, '')
        .replace(/^\+82|^0082/, '0');
      if (!/^\+?\d{8,15}$/.test(phone)) continue;
      const key = name + '|' + phone;
      if (!seen.has(key)) {
        seen.add(key);
        choices.push({ name, phone });
      }
    }
  }
  return choices;
}

// Read only the file explicitly chosen by the user. Do not upload its contents.
export function parseContactFile(text) {
  if (text.length > 1024 * 1024)
    throw Error('연락처 파일은 1MB 이하로 선택하세요.');
  const unfolded = text.replace(/=\r?\n/g, '').replace(/\r?\n[ \t]/g, '');
  const cards = unfolded.match(/BEGIN:VCARD[\s\S]*?END:VCARD/gi) || [];
  if (!cards.length) throw Error('연락처 파일(.vcf)을 선택하세요.');
  if (cards.length > 500)
    throw Error('한 번에 500개 이하의 연락처를 선택하세요.');
  return contactChoices(
    cards.map((card) => {
      const data = { name: '', tel: [] };
      for (const line of card.split(/\r?\n/)) {
        const colon = line.indexOf(':');
        if (colon < 0) continue;
        const field = line.slice(0, colon),
          key = field.split(';')[0].split('.').at(-1).toUpperCase();
        let value = line.slice(colon + 1);
        if (/ENCODING=QUOTED-PRINTABLE/i.test(field)) {
          const charset = /CHARSET=([^;]+)/i.exec(field)?.[1] || 'utf-8';
          try {
            value = new TextDecoder(charset).decode(
              Uint8Array.from(value.match(/=[a-f0-9]{2}|[^=]/gi) || [], (v) =>
                v[0] === '=' ? parseInt(v.slice(1), 16) : v.charCodeAt(0),
              ),
            );
          } catch {
            throw Error(
              '연락처 이름의 문자 인코딩을 읽을 수 없습니다. UTF-8 연락처 파일을 선택하세요.',
            );
          }
        }
        value = value.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');
        if (key === 'FN') data.name = value;
        else if (key === 'N' && !data.name)
          data.name = value.split(';').filter(Boolean).join(' ');
        else if (key === 'TEL') data.tel.push(value);
      }
      return data;
    }),
  );
}

export function supportsNativeContactPicker(browser) {
  return (
    !!browser?.JinsimwooNative?.postMessage &&
    /\bJinsimwooContacts\/1\b/.test(browser.navigator.userAgent)
  );
}

export function pickNativeContact(browser, signal) {
  const bridge = browser.JinsimwooNative,
    id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const previous = bridge.onmessage;
    let timer;
    const finish = (value, error) => {
      clearTimeout(timer);
      if (bridge.onmessage === receive) bridge.onmessage = previous;
      signal?.removeEventListener('abort', cancel);
      if (error) reject(error);
      else resolve(value);
    };
    const cancel = () => finish([], new DOMException('취소됨', 'AbortError'));
    const receive = (event) => {
      let result;
      try {
        result = JSON.parse(event.data);
      } catch {
        return;
      }
      if (result.id !== id) {
        previous?.(event);
        return;
      }
      if (result.cancelled) finish([]);
      else if (result.ok) finish([result.contact]);
      else
        finish(
          null,
          new Error(result.error || '연락처를 불러오지 못했습니다.'),
        );
    };
    bridge.onmessage = receive;
    signal?.addEventListener('abort', cancel, { once: true });
    timer = setTimeout(
      () =>
        finish(
          null,
          new Error('연락처 선택 시간이 지났습니다. 다시 선택하세요.'),
        ),
      180000,
    );
    if (signal?.aborted) {
      cancel();
      return;
    }
    try {
      bridge.postMessage(JSON.stringify({ action: 'pick-contact', id }));
    } catch (error) {
      finish(null, error);
    }
  });
}
