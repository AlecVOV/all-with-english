<script setup lang="ts">
/**
 * Sign in with an email code, no password (round 8): needed to make or edit
 * a lesson, so every change has a name behind it. Any email works; a new one
 * gets an account (in no group). Teachers may use it too, or their password
 * on /teacher. Shows who is signed in once done.
 */
import { onMounted, ref } from 'vue';

const props = withDefaults(defineProps<{ why?: string }>(), { why: 'Để tạo hoặc sửa bài học, đăng nhập bằng email. Không cần mật khẩu: máy sẽ gửi một mã vào hộp thư.' });
const emit = defineEmits<{ done: [] }>();

const teacher = useTeacher();
const { session, isTeacher, sessionExpired } = teacher;
const step = ref<'email' | 'code' | 'loading'>('loading');
const email = ref('');
const code = ref('');
const busy = ref(false);
const error = ref('');
const sentTo = ref('');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function explain(e: unknown): string {
  const name = (e as { name?: string })?.name ?? '';
  const msg = (e as Error)?.message ?? '';
  if (name === 'CodeMismatchException' || /code/i.test(name)) return 'Mã chưa đúng hoặc đã hết hạn. Kiểm tra lại, hoặc bấm "Gửi lại mã".';
  if (name === 'LimitExceededException' || name === 'TooManyRequestsException') return 'Thử quá nhiều lần. Đợi vài phút rồi thử lại.';
  if (name === 'NotAuthorizedException') return 'Phiên đăng nhập đã hết hạn. Bấm "Gửi lại mã".';
  return msg || 'Không đăng nhập được, thử lại nhé.';
}

async function send() {
  error.value = '';
  if (!EMAIL.test(email.value.trim())) {
    error.value = 'Email chưa đúng dạng (ví dụ: ten@gmail.com).';
    return;
  }
  busy.value = true;
  try {
    const r = await teacher.startEmailSignIn(email.value);
    if (r === 'done') return emit('done');
    sentTo.value = email.value.trim();
    step.value = 'code';
    code.value = '';
  } catch (e) {
    error.value = explain(e);
  } finally {
    busy.value = false;
  }
}

async function confirm() {
  error.value = '';
  if (!/^\d{6,8}$/.test(code.value.replace(/\s+/g, ''))) {
    error.value = 'Mã gồm 6–8 chữ số trong email.';
    return;
  }
  busy.value = true;
  try {
    const r = await teacher.confirmEmailCode(code.value);
    if (r === 'done') emit('done');
    else error.value = 'Mã chưa đúng, thử lại hoặc gửi lại mã.';
  } catch (e) {
    error.value = explain(e);
  } finally {
    busy.value = false;
  }
}

async function logout() {
  await teacher.logout();
  step.value = 'email';
}

onMounted(async () => {
  await teacher.ensureSession();
  step.value = 'email';
  if (session.value) emit('done');
});
defineExpose({ logout });
</script>

<template>
  <PixelPanel class="login" label="SIGN IN">
    <p v-if="step === 'loading'" class="status" role="status">Đang kiểm tra<span class="blink">_</span></p>
    <template v-else-if="session">
      <p>
        Đã đăng nhập: <strong class="who">{{ session.email }}</strong>
        <span v-if="isTeacher" class="tag">giáo viên</span>
      </p>
      <PixelButton size="sm" @click="logout">Đăng xuất</PixelButton>
    </template>
    <form v-else-if="step === 'email'" class="form" @submit.prevent="send">
      <p v-if="sessionExpired" class="alert" role="status">Phiên đăng nhập đã hết hạn, đăng nhập lại nhé.</p>
      <p class="why">{{ props.why }}</p>
      <PixelInput v-model="email" label="Email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" placeholder="ten@gmail.com" />
      <PixelButton type="submit" variant="primary" :disabled="busy">{{ busy ? 'Đang gửi…' : 'Gửi mã đăng nhập' }}</PixelButton>
      <p class="muted">Tài khoản này chỉ để ghi tên người sửa bài. Học sinh chơi game vẫn không cần đăng nhập.</p>
    </form>
    <form v-else class="form" @submit.prevent="confirm">
      <p class="why">
        Đã gửi mã tới <strong class="who">{{ sentTo }}</strong> (người gửi: no-reply@chilonthon.com). Không thấy thì xem thư mục Spam/Quảng cáo.
      </p>
      <PixelInput v-model="code" label="Mã trong email" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="123456" />
      <div class="row">
        <PixelButton type="submit" variant="primary" :disabled="busy">{{ busy ? 'Đang kiểm tra…' : 'Đăng nhập' }}</PixelButton>
        <PixelButton :disabled="busy" @click="send">Gửi lại mã</PixelButton>
        <PixelButton :disabled="busy" @click="step = 'email'">Đổi email</PixelButton>
      </div>
    </form>
    <p v-if="error" class="alert" role="alert">{{ error }}</p>
  </PixelPanel>
</template>

<style scoped>
.login {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  margin-bottom: var(--sp-6);
}
.form {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  max-width: 480px;
}
.why {
  font-family: var(--font-read);
  font-size: var(--fs-read);
  line-height: 1.5;
}
.who {
  color: var(--color-highlight);
  font-weight: 400;
  overflow-wrap: anywhere;
}
.tag {
  margin-left: var(--sp-2);
  padding: 0 var(--sp-1);
  background: var(--color-fill-success);
  color: var(--color-text-on-accent);
  font-size: var(--fs-sm);
}
.muted {
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
}
.row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
}
</style>
