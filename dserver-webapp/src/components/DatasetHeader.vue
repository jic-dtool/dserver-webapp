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
          v-if="dataset.creator_id"
          class="text-body-medium d-flex align-center"
        >
          <v-icon
            size="x-small"
            class="mr-1"
            :color="dataset.creator_confirmed_at ? 'success' : undefined"
            >{{
              dataset.creator_confirmed_at
                ? "mdi-check-decagram"
                : "mdi-card-account-details-outline"
            }}</v-icon
          >
          <span class="creator-id" :title="creatorTitle">{{
            dataset.creator_id
          }}</span>
          <span class="ml-1">{{
            dataset.creator_confirmed_at
              ? `(confirmed ${formatDate(dataset.creator_confirmed_at)})`
              : "(not confirmed)"
          }}</span>
          <v-btn
            v-if="mayConfirm"
            size="x-small"
            variant="tonal"
            color="primary"
            class="ml-2"
            :loading="confirming"
            @click="confirmCreator()"
          >
            Confirm as mine
          </v-btn>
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
import { computed, onMounted, ref } from "vue";
import { filesize as filesizeLib } from "filesize";
import { useStore } from "@/store";
import { formatDate } from "@/utils/dateUtils";
import { dserverUri } from "@/utils/dtoolCommand";
import { useNotificationStore } from "@/stores/notifications";
import { useAuthStore } from "@/stores/auth";
import { serverUrl } from "@/config";
import {
  canConfirmCreator,
  fetchUserIdentity,
  requestCreatorConfirmation,
} from "@/services/creatorIdentity";
import type { UserIdentity } from "@/services/creatorIdentity";
import type { Dataset, ManifestItem } from "@/types";

const store = useStore();
const notifications = useNotificationStore();
const auth = useAuthStore();

// Identity the user logged in with: a user can confirm being the creator
// of datasets that name it.
const identity = ref<UserIdentity | null>(null);
const confirming = ref(false);

onMounted(async () => {
  if (auth.token) {
    identity.value = await fetchUserIdentity(auth.token, serverUrl);
  }
});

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

const mayConfirm = computed(() =>
  canConfirmCreator(dataset.value, identity.value),
);

const creatorTitle = computed(() => {
  const d = dataset.value;
  if (!d) return "";
  return d.creator_confirmed_at
    ? `Identity of the creator, confirmed by ${d.creator_confirmation_issuer}`
    : "Identity of the creator as claimed; nobody has confirmed it";
});

async function confirmCreator(): Promise<void> {
  if (!dataset.value || !auth.token) return;
  confirming.value = true;
  try {
    const answer = await requestCreatorConfirmation(
      dataset.value.uri,
      auth.token,
      serverUrl,
      window.location.href,
    );
    if (answer.confirmation_url) {
      // The identity provider signs: continue there, and come back.
      window.location.assign(answer.confirmation_url);
      return;
    }
    store.current_dataset = { ...dataset.value, ...answer };
    notifications.success("Confirmed that you created this dataset");
  } catch (err) {
    notifications.error(
      `Could not confirm the creator: ${(err as Error).message}`,
    );
  }
  confirming.value = false;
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

.creator-id {
  font-family: "Roboto Mono", monospace;
  font-size: 12px;
}

.uuid {
  font-family: "Roboto Mono", monospace;
  font-size: 12px;
}
</style>
