import GlassSurface from "@/site/bits/GlassSurface";
import Link from "@/site/i18n/link";
import { SplitHero } from "@/site/blocks/split-hero";
import type { Post } from "@/site/content/posts";
import { Underlined } from "@/site/ui/underlined";
import { BlogBackdrop } from "./blog-backdrop";
import { PostCover } from "./post-cover";
import { PostMeta } from "./post-meta";

/**
 * The newest post as the hero's picture: its cover, then its meta and title
 * in light type, on the navbar's own glass (the same GlassSurface and
 * settings), filling the card behind its content.
 */
function NewestPost({ post }: { post: Post }) {
  return (
    <Link
      href={`/blog/${post.slug}`}
      className="group relative isolate block rounded-[26px] p-2.5 shadow-[0_40px_120px_-30px_rgba(0,0,0,0.8)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-300"
    >
      <GlassSurface
        width="100%"
        height="100%"
        borderRadius={26}
        backgroundOpacity={0.62}
        saturation={1.5}
        brightness={52}
        opacity={0.9}
        blur={10}
        displace={0.5}
        distortionScale={-80}
        redOffset={0}
        greenOffset={2}
        blueOffset={4}
        className="absolute! inset-0 -z-10 bg-[rgba(14,14,28,0.5)]! shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14),inset_0_1px_0_rgba(255,255,255,0.18),0_12px_32px_-14px_rgba(0,0,0,0.6)]! transition-[background-color] duration-300 group-hover:bg-[rgba(24,24,44,0.55)]!"
      />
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
