// section-place.js: where a class section meets and who may take it. PURE
// (no react, firebase or expo imports), on the legacy snake_case section rows
// from firestore-data.js.
//
// LOCUS lists more than the two Chicago campuses under "Undergraduate": the
// Rome Center, online sections, partner high schools (dual credit), the
// Maywood medical campus and field sites. Three groups of sections are closed
// to an ordinary Chicago undergraduate:
//   - Rome Center sections ("Restricted to Rome Center students")
//   - dual-credit sections taught at partner high schools
//   - sections of the School of Continuing & Professional Studies (adults)
//
// Each answer comes from what LOCUS says about the section when the scraper
// saved it (campus code, the "Enrollment Requirements" line), and otherwise
// from the marks those sections carry in older data: the section number and
// the room.

const text = (v) => (v == null ? '' : String(v)).trim();
const firstLine = (v) => text(v).split('\n')[0].trim();

// The Campus column of LOCUS class search -> our place key.
const CAMPUS_PLACE = {
  LSC: 'lsc',
  WTC: 'wtc',
  ROME: 'rome',
  ONLN: 'online',
  LUMC: 'maywood',
  OFF: 'off-campus',
  CUNE: 'cuneo',
  WOOD: 'woodstock',
  ABRD: 'abroad',
  BEIJ: 'abroad',
  VIET: 'abroad',
};

const PLACE_LABEL = {
  rome: 'Rome',
  online: 'Online',
  maywood: 'Maywood',
  'high-school': 'High school',
  'off-campus': 'Off campus',
  cuneo: 'Vernon Hills',
  woodstock: 'Woodstock',
  abroad: 'Abroad',
};

/** Who the app is planning for. 'chicago' is an ordinary undergraduate. */
export const STUDENT_KINDS = ['chicago', 'rome', 'adult', 'dual-credit'];

/**
 * The group a section is reserved for: 'rome' | 'dual-credit' | 'adult', or
 * null when any undergraduate may take it. Restrictions by major or year
 * ("Restricted to 4 Year BSN Students") are not groups here: they return null.
 */
export function sectionAudience(section) {
  if (!section) return null;
  const restriction = text(section.requirements);
  const campus = text(section.campus).toUpperCase();
  const number = text(section.section_number).toUpperCase();

  if (campus === 'ROME' || /rome center/i.test(restriction)) return 'rome';
  if (/dual credit/i.test(restriction)) return 'dual-credit';
  if (/continuing\s*(&|and)\s*professional|\bSCPS\b/i.test(restriction)) return 'adult';

  // Older data has no campus or restriction. Rome sections are numbered A01,
  // A02 in LOCUS (saved as 01, 02 before the scraper kept the letter) and meet
  // in "JFRC" rooms; high-school sections are 800 to 899; adult-program
  // sections end in N (700N).
  // A section that carries a LOCUS campus code is not guessed at: any campus
  // but ROME (handled above) means it is not a Rome section, whatever its
  // number looks like.
  if (!campus) {
    if (/^JFRC\b/i.test(firstLine(section.building)) || /^JFRC\b/i.test(firstLine(section.room))) return 'rome';
    if (/^A\d/.test(number) || /^\d{2}$/.test(number)) return 'rome';
  }
  if (/^8\d\d/.test(number)) return 'dual-credit';
  if (/^\d+N$/.test(number)) return 'adult';
  return null;
}

/**
 * Where the section meets: 'rome' | 'online' | 'maywood' | 'high-school' |
 * 'off-campus' | 'cuneo' | 'woodstock' | 'abroad' | 'lsc' | 'wtc', or null
 * when the data does not say (a Chicago building name is resolved by the
 * buildings table, in commute-utils.campusOf, not here).
 */
export function sectionPlace(section) {
  if (!section) return null;
  const audience = sectionAudience(section);
  if (audience === 'rome') return 'rome';
  if (audience === 'dual-credit') return 'high-school';

  const campus = text(section.campus).toUpperCase();
  const building = firstLine(section.building) || firstLine(section.room);
  if (campus === 'ONLN' || /^online\b/i.test(building)) return 'online';
  if (CAMPUS_PLACE[campus]) return CAMPUS_PLACE[campus];
  if (/^off campus\b/i.test(building)) return 'off-campus';
  return null;
}

// The room as LOCUS gives it. Room strings often embed the building name
// ("Dumbach Hall - Room 227"), so it is not printed twice.
function roomText(section) {
  const room = text(section.room);
  const building = text(section.building);
  if (room && building && room.toLowerCase().includes(building.toLowerCase())) return room;
  return [building, room].filter(Boolean).join(' ');
}
const NOT_SET = /^(tba|to be announced)$/i;
const OFF = /^off campus$/i;

/**
 * Where the section meets, for the location line of a section row. A section
 * on a Chicago campus reads as its room, as before. One that meets elsewhere
 * leads with the place, so "TBA" is not all a Rome section says:
 *   'Rome Center, JFRC Main - Sala 2' | 'Rome Center' | 'Online' |
 *   'Maywood campus, MNSON - Room 2512A' | 'Off campus' |
 *   the high school's name, or 'Partner high school'
 * '' when there is nothing to show.
 */
export function whereLine(section) {
  if (!section) return '';
  const base = roomText(section);
  const named = base && !NOT_SET.test(base) ? base : '';
  const location = text(section.location);
  switch (sectionPlace(section)) {
    case 'rome': return named ? `Rome Center, ${named}` : 'Rome Center';
    case 'high-school': return location && !OFF.test(location) ? location : 'Partner high school';
    case 'online': return 'Online';
    case 'maywood': return named ? `Maywood campus, ${named}` : 'Maywood campus';
    case 'cuneo': return named ? `Cuneo Mansion, ${named}` : 'Cuneo Mansion, Vernon Hills';
    case 'woodstock': return named ? `Woodstock campus, ${named}` : 'Woodstock campus';
    case 'abroad': return location || 'Study abroad';
    case 'off-campus': {
      const detail = [named, location].find((v) => v && !OFF.test(v));
      return detail ? `Off campus, ${detail}` : 'Off campus';
    }
    default: return base;
  }
}

const GROUP_REQUIREMENT = {
  rome: 'Restricted to Rome Center students',
  'dual-credit': 'Restricted to dual-credit high school students',
  adult: 'Restricted to School of Continuing and Professional Studies students',
};

/**
 * Who may enroll, for class details: LOCUS's "Enrollment Requirements" line
 * when the scraper saved it, else the restriction the section's group implies,
 * else ''.
 */
export function requirementsLine(section) {
  if (!section) return '';
  return text(section.requirements) || GROUP_REQUIREMENT[sectionAudience(section)] || '';
}

/** A short label for a section that is not on a Chicago campus, else ''. */
export function placeLabel(section) {
  return PLACE_LABEL[sectionPlace(section)] || '';
}

/**
 * true when the section is taught online, false when LOCUS says in person,
 * null when it does not say (hybrid, independent study, no mode saved).
 */
export function isOnlineSection(section) {
  if (!section) return null;
  const place = sectionPlace(section);
  if (place === 'online') return true;
  const mode = text(section.instruction_mode).toLowerCase();
  if (mode.includes('online')) return true;
  if (/in.?person/.test(mode)) return false;
  return null;
}

/**
 * Whether a student of this kind may take the section.
 *   chicago:     everything that is not reserved for a group
 *   rome:        Rome Center sections only (Loyola does not allow a Rome
 *                student to enroll in sections elsewhere in the same term)
 *   adult:       unreserved sections plus the adult-program ones
 *   dual-credit: their high-school sections only
 */
export function canTake(section, kind = 'chicago') {
  const audience = sectionAudience(section);
  if (kind === 'rome') return audience === 'rome';
  if (kind === 'dual-credit') return audience === 'dual-credit';
  if (kind === 'adult') return audience === null || audience === 'adult';
  return audience === null;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const joinAnd = (items) => {
  if (items.length <= 1) return items[0] || '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
};

/** Where a student changes which sections they are shown. */
export const HIDDEN_HINT = 'To see them, change "Which classes I can take" in Profile.';

/**
 * What was left out of a list for this kind of student, in words:
 *   { total: 5, text: 'Not shown: 3 Rome Center sections and 2 high-school sections.' }
 * total 0 and text '' when nothing was left out.
 */
export function hiddenSummary(sections, kind = 'chicago') {
  const counts = { rome: 0, 'dual-credit': 0, adult: 0, open: 0 };
  let total = 0;
  for (const s of Array.isArray(sections) ? sections : []) {
    if (!s || canTake(s, kind)) continue;
    counts[sectionAudience(s) || 'open'] += 1;
    total += 1;
  }
  if (!total) return { total: 0, text: '' };
  const parts = [];
  if (counts.rome) parts.push(plural(counts.rome, 'Rome Center section', 'Rome Center sections'));
  if (counts['dual-credit']) parts.push(plural(counts['dual-credit'], 'high-school section', 'high-school sections'));
  if (counts.adult) parts.push(plural(counts.adult, 'adult-program section', 'adult-program sections'));
  if (counts.open) {
    const where = kind === 'rome' ? 'outside the Rome Center' : 'outside your high school';
    parts.push(plural(counts.open, `section ${where}`, `sections ${where}`));
  }
  return { total, text: `Not shown: ${joinAnd(parts)}.` };
}

/** The sections of `sections` a student of this kind may take, in order. */
export function sectionsFor(sections, kind = 'chicago') {
  return (Array.isArray(sections) ? sections : []).filter((s) => s && canTake(s, kind));
}
