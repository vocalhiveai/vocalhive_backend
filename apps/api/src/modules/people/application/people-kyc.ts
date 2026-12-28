import type { PeopleKycRecord } from '@vocalhive/contracts';
import type { kycVerifications } from '@vocalhive/db';
import type { StorageService } from '../../../platform/infrastructure/storage.service.js';

type KycRow = typeof kycVerifications.$inferSelect;

async function signDocument(storage: StorageService, key: string): Promise<string | null> {
  try {
    return await storage.presignDownload('private', key, 600);
  } catch {
    return null;
  }
}

/** Map a KYC row and replace stored private object keys with short-lived signed URLs. */
export async function mapKycRecord(storage: StorageService, row: KycRow): Promise<PeopleKycRecord> {
  const keys = row.documentUrls ?? [];
  const [documentLinks, selfieUrl] = await Promise.all([
    Promise.all(keys.map((key) => signDocument(storage, key))),
    row.selfieUrl ? signDocument(storage, row.selfieUrl) : Promise.resolve(null),
  ]);
  const documents: PeopleKycRecord['documents'] = [];
  documentLinks.forEach((url, index) => {
    if (url) documents.push({ label: index === 0 ? 'ID document' : `Document ${index + 1}`, url });
  });
  if (selfieUrl) documents.push({ label: 'Selfie', url: selfieUrl });
  return {
    id: row.id,
    tier: row.tier,
    status: row.status,
    bvnMasked: row.bvnMasked,
    ninMasked: row.ninMasked,
    documentUrls: documents.map((document) => document.url),
    selfieUrl,
    documents,
    reviewNote: row.reviewNote,
    reviewedBy: row.reviewedBy,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
