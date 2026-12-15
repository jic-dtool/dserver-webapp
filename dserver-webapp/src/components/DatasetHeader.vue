<template>
  <div v-if="dataset" class="dataset-header">
    <!-- Header Card -->
    <v-card variant="flat" class="mb-4">
      <v-card-item>
        <v-card-title
          class="text-title-large font-weight-medium d-flex align-center"
        >
          <span class="text-truncate">{{ dataset.name }}</span>
          <v-tooltip location="bottom">
            <template #activator="{ props }">
              <v-btn
                v-bind="props"
                icon="mdi-content-copy"
                size="x-small"
                variant="text"
                color="primary"
                class="ml-1"
                aria-label="Copy URI"
                @click="copyUri()"
              />
            </template>
            <code>{{ displayUri }}</code>
          </v-tooltip>
        </v-card-title>
        <v-card-subtitle class="text-body-medium">
          <v-icon size="x-small" class="mr-1">mdi-identifier</v-icon>
          <span class="uuid">{{ dataset.uuid }}</span>
        </v-card-subtitle>
        <v-card-subtitle class="text-body-medium">
          <v-icon size="x-small" class="mr-1">mdi-account</v-icon>
          {{ dataset.creator_username }}
        </v-card-subtitle>
        <v-card-subtitle
          v-if="creatorId"
          class="text-body-medium d-flex align-center signature-line"
        >
          <v-icon size="x-small" class="mr-1"
            >mdi-card-account-details-outline</v-icon
          >
          <span>
            Creator
            <a
              v-if="isLink(creatorId)"
              class="identity"
              :href="creatorId"
              target="_blank"
              rel="noopener"
              >{{ creatorId }}</a
            >
            <span v-else class="identity">{{ creatorId }}</span>
            <span
              v-if="!creatorSigned"
              class="ml-1"
              title="The dataset names this creator, but the creator has not signed it"
              >{{
                signatures.length > 0
                  ? "(named, has not signed)"
                  : "(named, dataset unsigned)"
              }}</span
            >
          </span>
        </v-card-subtitle>
        <v-card-subtitle
          v-for="signature in signatures"
          :key="signature.name"
          class="text-body-medium d-flex align-center signature-line"
        >
          <v-icon size="x-small" class="mr-1" color="success"
            >mdi-check-decagram</v-icon
          >
          <span>
            Signed by
            <a
              v-if="isLink(signature.subject)"
              class="identity"
              :href="signature.subject"
              target="_blank"
              rel="noopener"
              >{{ signature.subject }}</a
            >
            <span v-else class="identity">{{ signature.subject }}</span>
            as {{ signature.role }} on {{ formatDate(signature.signed_at) }},
            <span :title="signature.issuer">{{ issuerText(signature) }}</span>
            <span
              v-if="signature.readme_changed"
              class="ml-1"
              title="The README was edited after this signature was made; the signed data is unchanged"
              >· README changed since</span
            >
          </span>
        </v-card-subtitle>
        <v-card-subtitle v-if="maySign" class="text-body-medium">
          <v-btn
            v-if="methods.length === 1"
            size="x-small"
            variant="tonal"
            color="primary"
            prepend-icon="mdi-draw"
            :loading="signing"
            @click="sign(methods[0])"
          >
            Sign as creator
          </v-btn>
          <v-menu v-else>
            <template #activator="{ props }">
              <v-btn
                v-bind="props"
                size="x-small"
                variant="tonal"
                color="primary"
                prepend-icon="mdi-draw"
                append-icon="mdi-menu-down"
                :loading="signing"
              >
                Sign as creator
              </v-btn>
            </template>
            <v-list density="compact">
              <v-list-item
                v-for="method in methods"
                :key="method"
                :title="METHOD_TITLES[method]"
                :subtitle="METHOD_SUBTITLES[method]"
                @click="sign(method)"
              />
            </v-list>
          </v-menu>
        </v-card-subtitle>
      </v-card-item>
    </v-card>

    <!-- Metadata Chips -->
    <div class="d-flex flex-wrap ga-2">
      <v-chip
        variant="tonal"
        color="primary"
        size="small"
        prepend-icon="mdi-file-multiple"
      >
        {{ numItems }} items
      </v-chip>
      <v-chip
        variant="tonal"
        color="secondary"
        size="small"
        prepend-icon="mdi-harddisk"
      >
        {{ filesize(total_size_in_bytes) }}
      </v-chip>
      <v-chip variant="tonal" size="small" prepend-icon="mdi-calendar-plus">
        Created {{ formatDate(dataset.created_at) }}
      </v-chip>
      <v-chip variant="tonal" size="small" prepend-icon="mdi-calendar-check">
        Frozen {{ formatDate(dataset.frozen_at) }}
      </v-chip>
      <v-chip
        v-if="dataset.uploaded_by"
        variant="tonal"
        color="info"
        size="small"
        prepend-icon="mdi-account-arrow-up"
        :title="'Authenticated identity that registered this dataset'"
      >
        Uploaded by {{ dataset.uploaded_by
        }}<template v-if="dataset.uploaded_at">
          on {{ formatDate(dataset.uploaded_at) }}</template
        >
      </v-chip>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { filesize as filesizeLib } from "filesize";
import { useStore } from "@/store";
import { formatDate } from "@/utils/dateUtils";
import { dserverUri } from "@/utils/dtoolCommand";
import { useNotificationStore } from "@/stores/notifications";
import { useAuthStore } from "@/stores/auth";
import { serverUrl } from "@/config";
import {
  canSignAsCreator,
  fetchSignatures,
  fetchUserIdentity,
  hasSigned,
  issuedByProvider,
  requestSignature,
  signingMethods,
} from "@/services/signatures";
import type {
  Signature,
  SigningMethod,
  UserIdentity,
} from "@/services/signatures";
import type { Dataset, ManifestItem } from "@/types";

const store = useStore();
const notifications = useNotificationStore();
const auth = useAuthStore();

// Identity the user logged in with: a user signs datasets with it.
const identity = ref<UserIdentity | null>(null);
const signing = ref(false);

// Signatures as dserver verified them (with `readme_changed`), and the
// dataset they belong to; the dataset itself only lists a summary.
const verified = ref<{ uri: string; signatures: Signature[] } | null>(null);

const METHOD_TITLES: Record<SigningMethod, string> = {
  provider: "At the identity provider",
  server: "By this server",
};
const METHOD_SUBTITLES: Record<SigningMethod, string> = {
  provider: "The identity provider signs for you",
  server: "This server vouches for your login",
};

async function loadSignatures(uri: string | undefined): Promise<void> {
  if (!uri || !auth.token) return;
  const answer = await fetchSignatures(uri, auth.token, serverUrl);
  if (answer?.signatures && store.current_dataset?.uri === uri) {
    verified.value = { uri, signatures: answer.signatures };
  }
}

onMounted(async () => {
  if (auth.token) {
    identity.value = await fetchUserIdentity(auth.token, serverUrl);
  }
});

watch(() => store.current_dataset?.uri, loadSignatures, { immediate: true });

// Computed properties
const dataset = computed<Dataset | null>(() => {
  return store.current_dataset;
});

const numItems = computed(() => {
  return store.current_dataset_manifest && store.current_dataset_manifest.items
    ? Object.values(store.current_dataset_manifest.items).length
    : 0;
});

const total_size_in_bytes = computed(() => {
  if (
    !store.current_dataset_manifest ||
    !store.current_dataset_manifest.items
  ) {
    return 0;
  }
  let total = 0;
  Object.values(
    store.current_dataset_manifest.items as Record<string, ManifestItem>,
  ).forEach((item: ManifestItem) => {
    total = total + item.size_in_bytes;
  });
  return total;
});

const creatorId = computed(() => dataset.value?.creator_id ?? null);

const signatures = computed<Signature[]>(() => {
  const d = dataset.value;
  if (!d) return [];
  if (verified.value?.uri === d.uri) return verified.value.signatures;
  return d.signatures ?? [];
});

const creatorSigned = computed(() =>
  hasSigned(signatures.value, creatorId.value),
);

const methods = computed(() => signingMethods(identity.value));

const maySign = computed(() =>
  canSignAsCreator(
    dataset.value,
    signatures.value,
    identity.value,
    auth.username,
  ),
);

function isLink(id: string): boolean {
  return /^https?:\/\//.test(id);
}

function issuerText(signature: Signature): string {
  return issuedByProvider(signature)
    ? `issued by the identity provider (${signature.issuer})`
    : `issued by dserver (${signature.issuer})`;
}

async function sign(method: SigningMethod): Promise<void> {
  const d = dataset.value;
  if (!d || !auth.token) return;
  signing.value = true;
  try {
    const answer = await requestSignature(
      d.uri,
      auth.token,
      serverUrl,
      window.location.href,
      method,
    );
    if (answer.signing_url) {
      // The identity provider signs: continue there, and come back.
      window.location.assign(answer.signing_url);
      return;
    }
    if (answer.signature) {
      verified.value = {
        uri: d.uri,
        signatures: [...signatures.value, answer.signature],
      };
    }
    notifications.success("Signed this dataset as its creator");
  } catch (err) {
    notifications.error(
      `Could not sign the dataset: ${(err as Error).message}`,
    );
  }
  signing.value = false;
}

// With the signed URL plugin, the dtool command line accesses datasets
// through dserver (dtool-dserver), addressed by this web interface's host.
const displayUri = computed(() => {
  if (!dataset.value) return "";
  if (store.hasSignedUrlPlugin) {
    return dserverUri(dataset.value.uri) ?? dataset.value.uri;
  }
  return dataset.value.uri;
});

async function copyUri(): Promise<void> {
  try {
    await navigator.clipboard.writeText(displayUri.value);
    notifications.success(`Copied ${displayUri.value}`);
  } catch (err) {
    console.error("Failed to copy:", err);
    notifications.error("Failed to copy to clipboard");
  }
}

// Helper functions
function filesize(bytes: number): string {
  return filesizeLib(bytes) as string;
}
</script>

<style scoped>
.dataset-header {
  /* Parent container handles padding */
}

.ga-2 {
  gap: 8px;
}

.identity {
  font-family: "Roboto Mono", monospace;
  font-size: 12px;
  color: inherit;
}

.signature-line {
  white-space: normal;
}

.uuid {
  font-family: "Roboto Mono", monospace;
  font-size: 12px;
}
</style>
