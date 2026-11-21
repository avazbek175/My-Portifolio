import { About } from '@/components/sections/About';
import { Contact } from '@/components/sections/Contact';
import { Hero } from '@/components/sections/Hero';
import { Projects } from '@/components/sections/Projects';
import { Resume } from '@/components/sections/Resume';
import { Services } from '@/components/sections/Services';

export const PublicSite = () => (
  <main id='main-content' className='min-w-0'>
    <Hero />
    <Projects />
    <About />
    <Services />
    <Resume />
    <Contact />
  </main>
);
