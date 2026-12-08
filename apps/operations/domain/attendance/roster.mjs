// Spaces, tabs, and line breaks separate people. OCR never checks anyone in.
export function parseRoster(text) {
  const cleaned = String(text).normalize('NFKC')
    .replace(/(?:출근자|직원|출근)\s*명단/g, ' ')
    .replace(/\d{1,2}:\d{2}(?:\s*[~～-]\s*\d{1,2}:\d{2})?/g, ' ')
    .replace(/\d{4}[-/.년]\s*\d{1,2}[-/.월]\s*\d{1,2}일?/g, ' ');
  return [...new Set(cleaned.split(/[\s,;、|]+/u).map(s => s.replace(/^[-•·\d.)]+/, '').replace(/[():]+$/, '').trim()).filter(s => s.length > 0 && s.length <= 40 && !/^(?:이름|성명|직원|출근자|명단|출근|퇴근|휴무|스케줄|스케쥴|근무표|월|화|수|목|금|토|일|[~～-]+)$/.test(s) && !/^[\d년월일./:~-]+$/.test(s)))];
}
