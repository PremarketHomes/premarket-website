import { describe, it, expect, vi, afterEach } from 'vitest';
import { isPreviewDeployment } from '../../src/app/utils/previewEnvironment';

function setHostname(hostname) {
  vi.stubGlobal('window', { location: { hostname } });
}

describe('isPreviewDeployment', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is true on a Vercel preview URL', () => {
    setHostname('premarket-website-git-feature-branch-premarkethomes.vercel.app');
    expect(isPreviewDeployment()).toBe(true);
  });

  it('is false on real production', () => {
    setHostname('premarket.homes');
    expect(isPreviewDeployment()).toBe(false);
  });

  it('is false on a custom domain that merely contains "vercel" in a subdomain segment', () => {
    setHostname('vercel.premarket.homes');
    expect(isPreviewDeployment()).toBe(false);
  });

  it('is false when window is unavailable (server-side)', () => {
    vi.stubGlobal('window', undefined);
    expect(isPreviewDeployment()).toBe(false);
  });

  describe('isolated staging (its own Firebase project)', () => {
    afterEach(() => { vi.unstubAllEnvs(); });

    it('saves normally on an isolated staging build served from *.vercel.app', () => {
      vi.stubEnv('NEXT_PUBLIC_PREMARKET_STAGING', '1');
      vi.stubEnv('NEXT_PUBLIC_FIREBASE_PROJECT_ID', 'premarket-ows-staging-dbf1');
      setHostname('premarket-yourday-staging.vercel.app');
      expect(isPreviewDeployment()).toBe(false);
    });

    it('stays a preview when the staging flag is set but the build uses the live Firebase project', () => {
      vi.stubEnv('NEXT_PUBLIC_PREMARKET_STAGING', '1');
      vi.stubEnv('NEXT_PUBLIC_FIREBASE_PROJECT_ID', 'premarket-homes');
      setHostname('premarket-website-git-x-premarkethomes.vercel.app');
      expect(isPreviewDeployment()).toBe(true);
      vi.stubEnv('NEXT_PUBLIC_FIREBASE_PROJECT_ID', '');
      expect(isPreviewDeployment()).toBe(true); // unset = the live project
    });

    it('stays a preview without the staging flag, whatever the project', () => {
      vi.stubEnv('NEXT_PUBLIC_FIREBASE_PROJECT_ID', 'premarket-ows-staging-dbf1');
      setHostname('premarket-website-git-x-premarkethomes.vercel.app');
      expect(isPreviewDeployment()).toBe(true);
    });
  });
});
