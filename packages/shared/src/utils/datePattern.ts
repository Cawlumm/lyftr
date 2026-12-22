// The date patterns the catalogs name (`common.dateFormat.*`), drawn without a date library: the
// few tokens they use, and each language's month and day names. The names are spelled here rather
// than asked of Intl, whose tables differ between phones ("sep" or "sept"). Held to date-fns,
// pattern by pattern, in datePattern.test.ts: a new token or language is added there too.

interface Names { months: string; monthsShort: string; days: string; daysShort: string; daysNarrow: string; am: string; pm: string }

const NAMES: Record<string, Names> = {
  en: {
    months: 'January February March April May June July August September October November December',
    monthsShort: 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec',
    days: 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday',
    daysShort: 'Sun Mon Tue Wed Thu Fri Sat',
    daysNarrow: 'S M T W T F S',
    am: 'AM', pm: 'PM',
  },
  es: {
    months: 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre',
    monthsShort: 'ene feb mar abr may jun jul ago sep oct nov dic',
    days: 'domingo lunes martes miércoles jueves viernes sábado',
    daysShort: 'dom lun mar mié jue vie sáb',
    daysNarrow: 'd l m m j v s',
    am: 'a.m.', pm: 'p.m.',
  },
}

const TOKEN = /'[^']*'|E{1,5}|M{1,4}|d|y{4}|h|H|mm|a/g

export function formatPattern(d: Date, pattern: string, language: string): string {
  if (Number.isNaN(d.getTime())) throw new RangeError('Invalid time value')
  const names = NAMES[language] ?? NAMES.en
  const name = (list: string, at: number) => list.split(' ')[at]
  const month = d.getMonth()
  const hours = d.getHours()
  return pattern.replace(TOKEN, (token) => {
    switch (token) {
      case 'E': case 'EE': case 'EEE': return name(names.daysShort, d.getDay())
      case 'EEEE': return name(names.days, d.getDay())
      case 'EEEEE': return name(names.daysNarrow, d.getDay())
      case 'M': return String(month + 1)
      case 'MMM': return name(names.monthsShort, month)
      case 'MMMM': return name(names.months, month)
      case 'd': return String(d.getDate())
      case 'yyyy': return String(d.getFullYear()).padStart(4, '0')
      case 'h': return String(hours % 12 || 12)
      case 'H': return String(hours)
      case 'mm': return String(d.getMinutes()).padStart(2, '0')
      case 'a': return hours < 12 ? names.am : names.pm
      default: return token.startsWith("'") ? token.slice(1, -1) : token
    }
  })
}
