import { ArrowUpRight, Shield, Swords, Tv } from "lucide-react";
import { Logo } from "./Brand";

const CREATOR = { name: "Harry Chapman", url: "https://github.com/HazzJC" };

export function About() {
  return (
    <>
      <section className="page-heading">
        <div>
          <span className="sticker-tag grape">ABOUT THIS</span>
          <h1>
            Tiny clips.
            <br />
            <span className="pop">Big showdowns.</span>
          </h1>
          <p>
            Clip Clash is a comedy knockout for videos of thirty seconds or
            less. Get dealt a secret hand, back your funniest find, and let the
            room vote a champion. Or just flick through channels and rate what
            makes you laugh.
          </p>
        </div>
      </section>
      <div className="about-grid">
        <article className="creator-card">
          <span className="creator-avatar" aria-hidden="true">
            H
          </span>
          <span className="sticker-tag">CREATED BY</span>
          <h2>{CREATOR.name}</h2>
          <p>
            Clip Clash is an independent project, designed and built by{" "}
            {CREATOR.name}.
          </p>
          <a
            className="button grape"
            href={CREATOR.url}
            target="_blank"
            rel="noreferrer"
          >
            Visit Harry’s GitHub
            <ArrowUpRight size={18} />
          </a>
        </article>
        <div className="about-logo">
          <Logo />
        </div>
      </div>
      <section className="mode-cards about-facts">
        <article className="mode-card">
          <Swords size={26} />
          <h3>How a Clash works</h3>
          <p>
            Everyone gets ten private clips and backs one. Contenders meet
            head-to-head, the room watches together and votes, and the last clip
            standing wins.
          </p>
        </article>
        <article className="mode-card">
          <Tv size={26} />
          <h3>Where the clips come from</h3>
          <p>
            Complete YouTube videos of 1 to 30 seconds, found through community
            meme playlists and played in the official YouTube player. Ratings
            belong to this app, not YouTube.
          </p>
        </article>
        <article className="mode-card">
          <Shield size={26} />
          <h3>Your data</h3>
          <p>
            No sign-up. A guest credential in your browser keeps your nickname
            and ratings. <a href="./privacy.html">Read the privacy notice</a>.
          </p>
        </article>
      </section>
    </>
  );
}
