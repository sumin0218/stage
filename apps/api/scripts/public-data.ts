// What the seed scripts read from the public data (D56, docs/adr/0016-school-list.md and
// docs/adr/0017-department-list.md). The school seed names campuses from addresses, the department seed
// finds a department's campus with the same names and cleans the department names.

// Campus names for schools whose campuses share a city, by the district in the address.
export const campusNames: Record<string, Record<string, string>> = {
  가톨릭대학교: { 부천시: '성심교정', 서초구: '성의교정', 종로구: '성신교정' },
};

// The place a campus is known by: the city or county in a province, the county or the city itself
// in a metropolitan city. 충청남도 천안시 동남구 … is 천안, 인천광역시 강화군 … is 강화.
export function placeOf(address: string): string {
  const [first = '', second = ''] = address.split(/\s+/);
  if (/도$/.test(first) || /군$/.test(second)) return second.replace(/(특례시|시|군)$/, '');
  return first.replace(/(특별시|광역시|특별자치시)$/, '');
}

export function districtOf(address: string): string {
  return address.split(/\s+/)[1] ?? '';
}

// The data cuts names at 20 characters. A cut inside brackets leaves one open; keep what comes before
// it, the department the cut part belongs to. A name that is only a catch-all (기타) is not a department.
export function departmentName(raw: string): string | null {
  let name = raw.replace(/\s+/g, ' ').trim();
  if (name.startsWith('기타')) return null;
  const open: number[] = [];
  [...name].forEach((char, index) => {
    if (char === '(' || char === '[') open.push(index);
    else if ((char === ')' || char === ']') && open.length) open.pop();
  });
  if (open.length) name = [...name].slice(0, open[0]).join('').trim();
  return name.length ? name : null;
}
