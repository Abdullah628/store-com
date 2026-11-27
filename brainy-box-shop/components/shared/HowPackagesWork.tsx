/**
 * Cross-page re-export of the "How Our Packages Work" 3-step row.
 * Lives in shared/ so the home, about, and other content pages can
 * import from a single location. The source still lives in
 * components/home/ because that's where the section was first built;
 * we keep both paths working to avoid churn.
 */
export { default } from '@/components/home/HowPackagesWork';
