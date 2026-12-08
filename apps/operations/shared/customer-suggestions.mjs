const clean = (value) =>
  String(value || '')
    .normalize('NFKC')
    .trim();
const nameOrder = new Intl.Collator('ko');
export function createCustomerSuggestionIndex(reservations, directory = []) {
  const customers = new Map();
  for (const c of directory) {
    const name = clean(c.name),
      phone = clean(c.phone).replace(/^\+82/, '0').replace(/\D/g, '');
    if (name)
      customers.set(name + ':' + phone, {
        key: name + ':' + phone,
        name,
        phone,
        guests: undefined,
        count: 0,
        lastDate: null,
        at: '',
      });
  }
  for (const r of reservations) {
    const name = clean(r.name),
      phone = clean(r.phone).replace(/^\+82/, '0').replace(/\D/g, '');
    if (!name) continue;
    const key = name + ':' + phone;
    const previous = customers.get(key),
      at = r.date + ' ' + r.time;
    if (!previous)
      customers.set(key, {
        key,
        name,
        phone: r.phone || '',
        guests: r.guests,
        count: 1,
        lastDate: r.date,
        at,
      });
    else {
      previous.count++;
      if (at > previous.at)
        Object.assign(previous, { guests: r.guests, lastDate: r.date, at });
    }
  }
  return [...customers.values()]
    .sort(
      (a, b) =>
        b.count - a.count ||
        b.at.localeCompare(a.at) ||
        nameOrder.compare(a.name, b.name),
    )
    .map((customer) => ({
      customer,
      searchName: customer.name.toLocaleLowerCase(),
      searchPhone: customer.phone.replace(/\D/g, ''),
    }));
}

export function searchCustomerSuggestions(index, query = '') {
  const text = clean(query).toLocaleLowerCase();
  const digits = text.replace(/\D/g, '');
  const matches = [];
  for (const { customer, searchName, searchPhone } of index) {
    if (
      !text ||
      searchName.includes(text) ||
      (digits && searchPhone.includes(digits))
    ) {
      matches.push(customer);
      if (matches.length === 6) break;
    }
  }
  return matches;
}

export function customerSuggestions(reservations, query = '', directory = []) {
  return searchCustomerSuggestions(
    createCustomerSuggestionIndex(reservations, directory),
    query,
  );
}
