/**
 * The demo's notes API: the Android app's on-device one, plus the few calls
 * only the web app makes. Files are kept as data URLs in the database, since
 * there is nowhere to upload them.
 */
import { NoteApiNative as Local } from '../src/lib/api-native.js';
import { tasksDueCount } from '../src/lib/offline-edits.js';

const MAX_FILE = 5 * 1024 * 1024;

export function notInDemo() {
  return Object.assign(new Error('Not available in the demo'), { status: 403 });
}
const refuse = async () => { throw notInDemo(); };

function dataUrl(file) {
  if (file.size > MAX_FILE) return Promise.reject(new Error('Files in the demo can be up to 5 MB'));
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export const NoteApiNative = {
  ...Local,
  async getNoteCounts(today) { return { tasksDue: tasksDueCount(await Local.getNotes(), today), today }; },
  uploadImage: dataUrl,
  async uploadFile(file) {
    return { url: await dataUrl(file), mime: file.type || 'application/octet-stream', size: file.size };
  },
  async uploadAudio(file) { return { url: await dataUrl(file), mime: file.type, duration_ms: null }; },
  async get(path) {
    if (path === '/api/ai/history') return [];
    throw notInDemo();
  },
  post: refuse, put: refuse, patch: refuse, del: refuse,
  getMembers: refuse, addMember: refuse, updateMember: refuse, removeMember: refuse,
  getPublicLink: refuse, createPublicLink: refuse, removePublicLink: refuse,
  updateProfile: refuse,
};
