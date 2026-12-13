import { computed, ref } from 'vue';
import { ensureSession, useTeacher } from './useTeacher';
import { useProfile } from './useProfile';
import { useClassrooms, type Classroom } from './useClassrooms';
import { viewerOf, type Viewer } from '../utils/folderAccess';

/**
 * Who is looking at a lesson list, for utils/folderAccess (round 9): the
 * classes joined on this device (profile) and, for a teacher, the classes
 * they own (read once per sign-in and shared by every page). Signing out
 * drops the teacher part at once (the computed values follow the session).
 */
const teacherClasses = ref<Classroom[] | null>(null);
let loadedFor: string | null = null;
let pending: Promise<void> | null = null;

export function useLessonViewer() {
  const { profile } = useProfile();
  const { session, isTeacher, isAdmin } = useTeacher();

  /** Wait for the session and, for a teacher, their classes. Never throws. */
  async function ready(): Promise<void> {
    await ensureSession();
    const sub = isTeacher.value ? (session.value?.sub ?? null) : null;
    if (!sub) return;
    if (loadedFor === sub && teacherClasses.value) return;
    if (!pending) {
      pending = useClassrooms()
        .listClassrooms()
        .then(
          (list) => {
            teacherClasses.value = list;
            loadedFor = sub;
          },
          () => {
            // could not read the classes: the teacher sees community folders (and their profile's classes) only
          },
        )
        .finally(() => (pending = null));
    }
    await pending;
  }

  /** the teacher page already read the classes: share them */
  function setTeacherClasses(list: Classroom[]) {
    teacherClasses.value = list;
    loadedFor = session.value?.sub ?? null;
  }

  const ownClasses = computed(() =>
    isTeacher.value && teacherClasses.value && loadedFor === session.value?.sub ? teacherClasses.value.filter((c) => c.owner === session.value?.sub) : [],
  );
  /** an admin: every class (for names and the folder manager) */
  const allClasses = computed(() => (isTeacher.value && teacherClasses.value && loadedFor === session.value?.sub ? teacherClasses.value : []));

  const viewer = computed<Viewer>(() =>
    viewerOf({
      profileClassIds: profile.value.classes.map((c) => c.classId),
      ownClassIds: ownClasses.value.map((c) => c.id),
      admin: isAdmin.value,
    }),
  );

  /** the viewer's classes in display order: joined on this device, then taught */
  const classList = computed(() => [
    ...profile.value.classes.map((c) => ({ classId: c.classId, className: c.className || 'Lớp' })),
    ...ownClasses.value.map((c) => ({ classId: c.id, className: c.name })),
  ]);

  /** classId → name, from everything known */
  const classNames = computed(() => {
    const m = new Map<string, string>();
    for (const c of allClasses.value) m.set(c.id, c.name);
    for (const c of profile.value.classes) if (c.className) m.set(c.classId, c.className);
    return m;
  });

  return { viewer, ready, setTeacherClasses, ownClasses, allClasses, classList, classNames };
}
