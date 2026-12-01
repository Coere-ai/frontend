import Link from "@/site/i18n/link";
import { SplitHero } from "@/site/blocks/split-hero";
import type { Post } from "@/site/content/posts";
import { Underlined } from "@/site/ui/underlined";
import { BlogBackdrop } from "./blog-backdrop";
import { PostCover } from "./post-cover";
import { PostMeta } from "./post-meta";

/** The newest post as the hero's picture: its cover in a dark glass card, its meta and title under it in light type. */
function NewestPost({ post }: { post: Post }) {
  return (
    <Link
      href={`/blog/${post.slug}`}
      className="group block rounded-[26px] bg-[rgba(14,14,28,0.5)] p-2.5 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14),inset_0_1px_0_rgba(255,255,255,0.18),0_40px_120px_-30px_rgba(0,0,0,0.8)] backdrop-blur-xl backdrop-saturate-150 transition-colors duration-300 hover:bg-[rgba(24,24,44,0.55)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-300"
    >
      <PostCover
        post={post}
        priority
        sizes="(min-width: 1024px) 50vw, 100vw"
        className="rounded-[18px]"
        imageClassName="transition-transform duration-[900ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.025]"
      />
      <div className="px-3.5 pt-5 pb-4 md:px-5 md:pt-6 md:pb-5">
        <PostMeta post={post} dark />
        <h2 className="mt-2.5 text-[24px] leading-[1.15] font-semibold tracking-[-0.03em] text-white text-balance md:text-[30px]">
          <Underlined big light>{post.title}</Underlined>
        </h2>
      </div>
    </Link>
  );
}

/**
 * The blog's opening, on the dark split hero the product pages use: the
 * title, one line and a way to the newest post on the left, and that post
 * as a large card on the right. The hero marks itself dark, so the glass
 * navbar over it turns dark too.
 */
export function BlogHero({ post, words }: { post: Post; words: { title: string; line: string; readNewest: string } }) {
  return (
    <SplitHero
      title={words.title}
      line={words.line}
      primary={{ href: `/blog/${post.slug}`, label: words.readNewest }}
      app={<NewestPost post={post} />}
      appFit="contained"
      backdrop={<BlogBackdrop />}
      tone="dark"
    />
  );
}
