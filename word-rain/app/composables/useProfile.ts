import { ref, type Ref } from 'vue';
import { loadProfile, saveProfile } from './useGameResults';
import { activeClass, addClass, removeClass, setActiveClass, type ClassMembership, type StudentProfile } from '../utils/profile';

/**
 * The student profile, shared by every component on the page (PRESS START
 * card, home panel, /profile). Each change is saved at once.
 */
const profile = ref<StudentProfile | null>(null);

function current(): StudentProfile {
  if (!profile.value) profile.value = loadProfile();
  return profile.value;
}

function commit(next: StudentProfile) {
  profile.value = next;
  saveProfile(next);
}

export function useProfile() {
  current();
  return {
    profile: profile as Ref<StudentProfile>,
    active: () => activeClass(current()),
    update: (patch: Partial<StudentProfile>) => commit({ ...current(), ...patch }),
    join: (m: Omit<ClassMembership, 'joinedAt'>) => commit(addClass(current(), m)),
    leave: (classId: string) => commit(removeClass(current(), classId)),
    switchTo: (classId: string | null) => commit(setActiveClass(current(), classId)),
    /** read the device again (after restoring a backup or clearing data) */
    reload: () => (profile.value = loadProfile()),
  };
}
