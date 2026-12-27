/**
 * The prerender script is plain JavaScript so the build can run it without compiling it;
 * this declaration gives the test its shape instead of an implicit `any`.
 */
export declare function prerender(options?: {
  dist?: string;
  renderer?: string;
}): Promise<string[]>;
export declare function verify(options?: { dist?: string }): string[];
