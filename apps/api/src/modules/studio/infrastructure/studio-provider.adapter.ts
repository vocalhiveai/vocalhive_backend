import { Injectable } from '@nestjs/common';

export interface StudioProviderConnection {
  key: string;
  status: string;
  baseUrl: string | null;
  latencyMs: number | null;
}

export interface StudioGenerationRequest {
  reference: string;
  featureType: string;
  modelKey: string | null;
  prompt: string | null;
}

export interface StudioGenerationResult {
  ok: boolean;
  outputKey?: string;
  durationSeconds?: number;
  error?: string;
}

/** Provider interface for Vocal Studio and music video external calls. */
export abstract class StudioProviderAdapter {
  abstract testConnection(provider: StudioProviderConnection): Promise<{ ok: boolean; latencyMs: number; message: string }>;
  abstract submitGeneration(input: StudioGenerationRequest): Promise<StudioGenerationResult>;
  abstract submitMusicVideo(input: StudioGenerationRequest): Promise<StudioGenerationResult>;
}

/** Deterministic mock adapter used locally and in tests. No external network calls are made. */
@Injectable()
export class MockStudioProviderAdapter extends StudioProviderAdapter {
  private mode: 'success' | 'failure' = 'success';

  /** Switch the simulated provider outcome (used by integration tests). */
  setMode(mode: 'success' | 'failure'): void {
    this.mode = mode;
  }

  async testConnection(provider: StudioProviderConnection): Promise<{ ok: boolean; latencyMs: number; message: string }> {
    if (this.mode === 'failure') {
      return { ok: false, latencyMs: 0, message: 'Mock provider connection failed' };
    }
    const latencyMs = 90 + (provider.key.length % 5) * 20;
    return { ok: true, latencyMs, message: `Mock connection to ${provider.key} succeeded` };
  }

  async submitGeneration(input: StudioGenerationRequest): Promise<StudioGenerationResult> {
    if (this.mode === 'failure') {
      return { ok: false, error: 'Mock provider generation failed' };
    }
    return {
      ok: true,
      outputKey: `studio/generations/${input.reference}.mp3`,
      durationSeconds: input.featureType === 'lyrics' ? 0 : 120 + (input.reference.length % 60),
    };
  }

  async submitMusicVideo(input: StudioGenerationRequest): Promise<StudioGenerationResult> {
    if (this.mode === 'failure') {
      return { ok: false, error: 'Mock video provider failed' };
    }
    return {
      ok: true,
      outputKey: `studio/music-videos/${input.reference}.mp4`,
      durationSeconds: 150 + (input.reference.length % 60),
    };
  }
}
