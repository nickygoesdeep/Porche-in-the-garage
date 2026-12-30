import type { ReactNode } from 'react'
import { WHAT_AN_AI_SEES, WHO_YOU_ARE } from '../lib/accessWords.js'
import { APP_NAME } from '../../../core/src/config.js'
import { Icon } from '../ui/Icon.js'
import { LegalLinks } from '../ui/LegalLinks.js'
import { Title } from '../ui/Title.js'

/** Something only the owner can fill in. Shown as a gap, so that it can't be missed. */
const Gap = ({ children }: { children: string }) => <mark>[{children}]</mark>

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h2>{title}</h2>
    {children}
  </section>
)

const Page = ({ title, children }: { title: string; children: ReactNode }) => (
  <main className="page legal">
    <a href="/" className="back">
      <Icon name="back" />
      {APP_NAME}
    </a>
    <Title>{title}</Title>
    <p className="notice words warning">
      <Icon name="warning" />
      <span>Draft, not yet reviewed. It may change, and the parts in brackets are still to be filled in.</span>
    </p>
    {children}
    <LegalLinks />
  </main>
)

const Contact = () => (
  <Part title="Who runs this">
    <p>
      {APP_NAME} is run by <Gap>the owner's legal name</Gap>. You can write to <Gap>a contact address</Gap>.
    </p>
  </Part>
)

/** Each statement here is about what the code does. Change it when that changes. */
export const Privacy = () => (
  <Page title="Privacy policy">
    <p className="lead">
      {APP_NAME} keeps what you type into it about your money so that it can show it back to you. We don't sell it, show ads, or use it for anything else.
    </p>
    <Contact />
    <Part title="What is stored">
      <ul className="points">
        <li>From Google, when you sign in: your email address, the name and picture on your Google account, and Google's own number for it. We never see your Google password.</li>
        <li>
          What you enter: your accounts and their balances, transactions, jobs and how you move money between them, promises, check-ins, rules,
          the app's own suggestions you turn down, your timezone and your check-in day. This includes anything private you write in a name or a description.
        </li>
        <li>
          From a bank file you choose: the rows you bring in, with when you did and for which account. For each account we also remember how the columns of its
          bank files are laid out, so that you choose them only once. The file itself is read on your device and isn't sent to us.
        </li>
        <li>
          If you connect an AI: its name, what it may do, and when you connected and disconnected it. This stays after you disconnect it, and so do the two
          things below, until you delete your account.
        </li>
        <li>
          What an AI suggests, whether or not you approve it. If you decline a suggestion, or the AI takes it back, the changes in it are deleted from the live
          database. The AI's name, what kind of suggestion it was, its heading and reason, when it came and what became of it stay, with codes that tell whether
          the same one is sent again.
        </li>
        <li>
          A log of what you approved: each row it changed, as it was before and after, with the AI's name, when, and whether you undid it. This lets you see it
          and undo it. The log and the suggestions stay even if you delete the purchase or the job it was about.
        </li>
        <li>Made by the app: a random number for your calendar reminder, so that a calendar can tell yours from anyone else's. It says nothing about you.</li>
      </ul>
      <p>There is no connection to your bank. We never ask for a bank login or a full account number, so please don't type one in.</p>
    </Part>
    <Part title="Where it is stored">
      <ul className="points">
        <li>Supabase keeps the database and runs sign-in. Your data is in its US East region, in Ohio.</li>
        <li>
          Vercel delivers this website and runs the small part of it that deletes accounts and answers AIs. <Gap>which region, to be confirmed</Gap>
        </li>
        <li>Google signs you in.</li>
      </ul>
      <p>
        Like any website's hosts, these companies see technical details such as your internet address when you visit, and keep their own logs. When our own
        code records a problem, it leaves out amounts, descriptions, email addresses and sign-in details.
      </p>
    </Part>
    <Part title="On your device">
      <p>
        So that you can look at your money offline, a copy of it, and of AI suggestions waiting for you if they fit, is kept in your browser, along with your
        sign-in. The copy is not encrypted: someone who can use your unlocked device could read it. Signing out deletes it, so sign out on a device you share. We use this storage only to make the app work, not to
        follow you, and there are no analytics or advertising trackers.
      </p>
      <p>
        It also keeps what you typed in setup but haven't saved, and which balances you said match your bank in a check-in you haven't finished. Those stay in
        the one tab until you close the tab or sign out. Your answer about this device's timezone, once you have given one, stays until you sign out.
      </p>
    </Part>
    <Part title="If you connect an AI">
      <p>
        Nothing is shared with an AI unless you connect one and say yes. Then it can see {WHAT_AN_AI_SEES}. {WHO_YOU_ARE} It can suggest changes only if you
        allowed that, and nothing changes until you approve it here. What it reads goes to the company that runs it, and from then on that company's own
        terms and privacy policy apply. We can't take back what it has already read. Declining or deleting something here, or deleting your account, doesn't
        delete any copy that company has. You can change what it may do, or disconnect it, in Settings, and that counts from its next request.
      </p>
    </Part>
    <Part title="Who else can see it">
      <p>
        We don't sell your data or share it with advertisers. The database gives a signed-in person, and an AI they connected, only that
        person's rows. The people who run {APP_NAME} can reach the database in order to look after it. <Gap>what happens if the law requires data to be handed over</Gap>
      </p>
    </Part>
    <Part title="Your copy, and deleting">
      <p>
        In Settings you can download everything the app stores about your money, whenever you're online. That file also holds the AIs you connected, what they
        suggested and the log of what you approved. A declined suggestion is in it without its changes.
      </p>
      <p>
        You can also delete your account there. That removes your sign-in and every row of yours from the app's own tables in the live database, what AIs
        suggested and the log with them. Backups are separate: Supabase says it keeps daily backups for 7 days on the plan we use, so your data can remain in those until they expire.{' '}
        <Gap>backup period to be confirmed by the owner</Gap>
      </p>
      <p>
        Supabase, which runs sign-in, also keeps its own logs, such as when someone signed in and that an account was deleted. An entry can hold your id, name,
        email address and internet address, and deleting your account doesn't remove it. <Gap>how long these are kept, to be confirmed</Gap>
      </p>
      <p>
        While sign-up is limited, we also keep a list of the email addresses that may join. Deleting your account doesn't take your address off that list, so
        that you could come back. Write to us to have it removed.
      </p>
    </Part>
    <Part title="Children">
      <p>
        {APP_NAME} isn't meant for anyone under <Gap>minimum age</Gap>.
      </p>
    </Part>
    <Part title="Changes">
      <p>
        If this policy changes, the new one will be on this page. <Gap>date it takes effect, and how people are told</Gap>
      </p>
    </Part>
  </Page>
)

export const Terms = () => (
  <Page title="Terms">
    <p className="lead">The short version: {APP_NAME} helps you plan your own money. It doesn't move it, and it isn't a financial adviser.</p>
    <Contact />
    <Part title="What it is">
      <ul className="points">
        <li>A place to write down what you have, and to give every dollar a job.</li>
        <li>It has no connection to your bank and can't move real money. Moving money between jobs only changes your plan.</li>
        <li>Its figures come from what you type in, bring in, or approve from an AI. Check them against your bank before you rely on them.</li>
      </ul>
    </Part>
    <Part title="Not financial advice">
      <p>
        Nothing here is financial, investment, tax or legal advice, and that includes anything a connected AI says. What you do with your money is your decision.
      </p>
    </Part>
    <Part title="Your account">
      <ul className="points">
        <li>You sign in with Google, so keep that account safe. Anyone who can use it can see your money here.</li>
        <li>Sign-up may be limited, so not everyone can join.</li>
        <li>What you enter stays yours. You can download it, and delete your account, in Settings.</li>
        <li>Please don't use {APP_NAME} to break the law, or try to reach other people's data.</li>
      </ul>
    </Part>
    <Part title="AIs you connect">
      <p>
        An AI you connect is made by another company, under its own terms. It can misunderstand you. If you let one suggest changes, look at each one before
        you approve it. What changed is listed in Settings, and can be undone there. If you have changed something since, you are asked first what to keep, and
        some of it may have to stay.
      </p>
    </Part>
    <Part title="No promises about being perfect">
      <p>
        {APP_NAME} is an early version, offered as it is. It may have mistakes, or be unavailable, and it may change or stop.{' '}
        <Gap>limits of responsibility, for a lawyer to write</Gap>
      </p>
    </Part>
    <Part title="The law that applies">
      <p>
        <Gap>governing law</Gap>
      </p>
    </Part>
  </Page>
)
