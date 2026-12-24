import { Component } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { PROFILE } from '../data/profile';
import { Home } from '../pages/home';
import { Profile, buildPersonJsonLd } from '../pages/profile';
import { SITE } from './site.config';

@Component({ template: '' })
class Blank {}

const ld = () => document.head.querySelector<HTMLScriptElement>('script#jsonld-site');

describe('Person JSON-LD', () => {
  it('parses and every field matches what /fjpimienta shows', () => {
    const person = JSON.parse(JSON.stringify(buildPersonJsonLd()));
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Profile);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent ?? '';
    expect(person['@type']).toBe('Person');
    expect(el.querySelector('h1')?.textContent?.trim()).toBe(person.name);
    expect(text).toContain(person.jobTitle);
    expect(text).toContain(`${person.address.addressLocality}, ${person.address.addressRegion}`);
    expect(person.url).toBe(`${SITE.url}/fjpimienta`);
    expect(person.image).toBe(`${SITE.url}${el.querySelector('img')!.getAttribute('src')}`);
    const links = Array.from(el.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    for (const url of person.sameAs as string[]) expect(links).toContain(url);
    expect(person.sameAs).toEqual([PROFILE.linkedin.url, PROFILE.facebook.url]);
    expect(JSON.stringify(person)).not.toMatch(/gmail|[a-z]@[a-z]|tel:|github/i);
    expect(person.worksFor['@id']).toBe(`${SITE.url}/#business`);
    for (const topic of person.knowsAbout as string[]) expect(text).toContain(topic);
    expect(Object.keys(person).sort()).toEqual(['@context', '@id', '@type', 'address', 'image', 'jobTitle', 'knowsAbout', 'name', 'sameAs', 'url', 'worksFor']);
  });

  it('is emitted only on /fjpimienta; home keeps its graph', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', pathMatch: 'full', component: Home },
          { path: 'fjpimienta', component: Profile },
          { path: 'portfolio', component: Blank },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/fjpimienta');
    expect(JSON.parse(ld()!.textContent!)['@type']).toBe('Person');
    await harness.navigateByUrl('/portfolio');
    expect(ld()).toBeNull();
    await harness.navigateByUrl('/');
    expect(JSON.parse(ld()!.textContent!)['@graph'][0]['@type']).toBe('LocalBusiness');
    await harness.navigateByUrl('/fjpimienta');
    expect(document.head.querySelectorAll('script#jsonld-site')).toHaveLength(1);
  });
});
