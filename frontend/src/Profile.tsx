import blogger from './assets/links/blogger.png'
import github from './assets/links/github.png'
import linkedin from './assets/links/linkedin.png'
import medium from './assets/links/medium.png'
import twitter from './assets/links/twitter.png'
import wordpress from './assets/links/wordpress.png'
import youtube from './assets/links/youtube.png'
import photo from './assets/marcio.webp'

const LINKS = [
  ['LinkedIn', 'https://linkedin.com/in/marciogh', linkedin],
  ['GitHub', 'https://github.com/marciogh', github],
  ['Medium', 'https://medium.com/@marcioghiraldelli', medium],
  ['YouTube', 'https://www.youtube.com/user/marciogh/videos', youtube],
  ['X (Twitter)', 'https://twitter.com/marciogh', twitter],
  ['WordPress', 'https://marciogh.wordpress.com/', wordpress],
  ['Blogger', 'https://marcio-gh.blogspot.com/', blogger],
] as const

export function Profile() {
  return (
    <header className="on-panel relative shrink-0 overflow-clip border-b border-panel-line bg-panel text-panel-ink lg:flex lg:border-r lg:border-b-0 lg:h-dvh lg:flex-col">
      <div className="py-4 pr-28 pl-5 lg:p-8 lg:pb-0">
        <h1 className="font-display text-2xl leading-none font-extrabold tracking-tight lg:text-[2.75rem] lg:leading-[0.95]">
          Marcio Ghiraldelli
        </h1>
        <p className="mt-1.5 text-sm leading-snug lg:mt-4 lg:text-lg">
          Software engineer and cloud architect in Sydney
        </p>
        <nav aria-label="Marcio elsewhere" className="mt-2.5 lg:mt-6">
          <ul className="flex flex-wrap gap-1 lg:gap-1.5">
            {LINKS.map(([name, url, icon]) => (
              <li key={name}>
                <a href={url} title={name} target="_blank" rel="noreferrer" className="block rounded-md hover:opacity-75">
                  <img src={icon} alt={name} width={48} height={48} className="size-7 object-contain lg:size-8" />
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      {/* Multiplying blends the photo's white background into the panel. */}
      <img
        src={photo}
        alt="Marcio smiling, wearing a red T-shirt"
        width={689}
        height={910}
        className="pointer-events-none absolute right-2 bottom-0 h-[92%] w-auto mix-blend-multiply lg:static lg:mt-auto lg:h-auto lg:max-h-[58dvh] lg:w-full lg:object-contain lg:object-bottom"
      />
    </header>
  )
}
