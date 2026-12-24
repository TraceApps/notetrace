// The sample notes. Dates are counted from today, so the demo never looks old.
import { dbInit, getDb } from '../src/lib/db-native.js';
import { NoteApiNative as api } from './api-local.js';

const pad = n => String(n).padStart(2, '0');
function day(offset) {
  const d = new Date(); d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function at(offset, hour, minute = 0) {
  const d = new Date(); d.setDate(d.getDate() + offset); d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

export async function seed() {
  localStorage.setItem('wl_localUserName', JSON.stringify('Alex Rivera'));
  localStorage.setItem('wl_setupComplete', 'true');
  await dbInit();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const L = {};
  for (const [name, color] of [['Home', 'moss'], ['Homelab', 'tide'], ['Training', 'clay'], ['Kitchen', 'sand'], ['Ideas', 'plum']]) {
    L[name] = (await api.createLabel({ name, color })).id;
  }
  // [hours since it was changed, note]
  const notes = [
    [0, { title: 'Welcome to the NoteTrace demo', color: 'plum', pinned: true, body_md: 'This is the real app on sample notes, so change whatever you like. Sharing, sync and the Trace assistant need your own server.\n\n- Type `/` in a note for headings, lists and tables\n- Link notes with double brackets: [[Asheville weekend]]\n- Press **Ctrl K** to search\n\nIt all stays in this browser. **Reset** at the top brings these notes back.' }],
    [2, { title: 'Groceries', kind: 'checklist', color: 'moss', pinned: true, labels: [L.Home], items: [{ text: 'Chicken thighs' }, { text: 'Jasmine rice' }, { text: 'Limes (3)' }, { text: 'Greek yogurt', checked: true }, { text: 'Coffee beans', checked: true }] }],
    [5, { title: 'Homelab to-do', color: 'tide', pinned: true, labels: [L.Homelab], body_md: 'Move **Jellyfin** transcodes to the Arc card.\n\n- Renew the wildcard cert this month\n- Try an Authentik outpost for the RomM subdomain' }],
    [20, { title: 'This week', kind: 'checklist', color: 'sky', in_tasks: true, items: [{ text: 'Pay the water bill', due_date: day(0) }, { text: 'Water the plants', due_date: day(1), due_repeat: 'weekly' }, { text: 'Renew library books', due_date: day(3) }, { text: 'Call the dentist', checked: true }] }],
    [26, { title: 'Sourdough schedule', color: 'sand', labels: [L.Kitchen], body_md: '**9 PM** feed starter\n\n**9 AM** mix, autolyse 1h\n\n**10 AM** bulk, folds every 30m\n\n**3 PM** shape, fridge overnight' }],
    [30, { title: 'Pick up dry cleaning', body_md: 'Before they close at 6.', reminder_at: at(1, 17, 15), reminder_tz: tz }],
    [49, { title: 'Asheville weekend', kind: 'checklist', color: 'tide', items: [{ text: 'Book the cabin', checked: true }, { text: 'Dog sitter Fri to Sun' }, { text: 'Parkway overlook list' }] }],
    [55, { title: 'Deload week', color: 'clay', labels: [L.Training], body_md: 'Week 5 felt heavy. Drop squat to 70% and keep bench volume the same. Ask about the left knee at the next physio visit.' }],
    [74, { title: 'Garage workbench', labels: [L.Home, L.Ideas], body_md: 'Pegboard left of the window, drill station under it.\n\n| Shelf | Holds |\n| --- | --- |\n| Top | Paint, stain |\n| Middle | Drill, bits |\n| Bottom | Shop vac |' }],
    [98, { title: 'Movie night', kind: 'checklist', items: [{ text: 'Arrival' }, { text: 'Past Lives' }, { text: 'The Iron Claw', checked: true }] }],
    [120, { title: 'Quote', color: 'rose', body_md: '> The only way out is through.\n\nSomeone said this at the gym and it stuck.' }],
    [150, { title: 'Gift ideas', kind: 'checklist', color: 'orchid', labels: [L.Ideas], items: [{ text: 'Mom: ceramic pour-over set' }, { text: 'Dad: multitool', checked: true }] }],
    [900, { title: 'Old router settings', labels: [L.Homelab], archived: true, body_md: 'Kept from before the move. Channel 36, 80 MHz.' }],
  ];
  const db = await getDb();
  for (const [hours, note] of notes) {
    const { id } = await api.createNote(note);
    const when = new Date(Date.now() - hours * 3600e3).toISOString();
    await db.run('UPDATE notes SET created_at = ?, updated_at = ? WHERE id = ?', [when, when, id]);
  }
  await db.save();
}
