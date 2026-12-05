/* Set Prep - sample data (this week's set) and starter templates.
   Only titles, keys, BPMs, CCLI numbers and the public-domain tag chart. No copyrighted lyrics. */
(function (SP) {
  'use strict';

  SP.SAMPLE_SONGS = [
    { id: 'c7198480', title: 'Jesus Name Above All Names', authors: 'Tom Eccleshall', ccli: '7198480', key: 'A', bpm: '118', time: '4/4' },
    { id: 'c7148068', title: 'Lift You High', authors: 'Bowe, Jay, Kaple, Armstrong', ccli: '7148068', key: 'G', bpm: '72', time: '4/4' },
    { id: 'c5060834', title: 'This Is Our God', authors: 'Reuben Morgan', ccli: '5060834', key: 'A', bpm: '80', time: '4/4',
      notes: 'Not the Phil Wickham / Brandon Lake song of the same name.' },
    { id: 'x-o-come-let-us-adore-him-tag', title: 'O Come Let Us Adore Him (Tag)', authors: 'Traditional', ccli: '', key: 'A', bpm: '', time: '4/4',
      presenterNote: 'Phil added to Presenter',
      notes: 'Not on SongSelect. Custom ChordPro chart in Charts. Not the Hillsong song (CCLI 6089319).',
      chordpro: '{title: O Come, Let Us Adore Him (Tag)}\n{author: Traditional}\n{key: A}\n{time: 4/4}\n\n{comment: Tag 1}\n[A]O come, let us adore Him,\n[A]O come, let us adore [E]Him,\n[D]O come, [E]let us a[F#m]dore [D]Him,\n[A]Christ [E]the [A]Lord.\n\n{comment: Tag 2}\n[A]For He alone is worthy,\n[A]For He alone is wor[E]thy,\n[D]For He [E]alone is [F#m]wor[D]thy,\n[A]Christ [E]the [A]Lord.\n\n{comment: Tag 3}\n[A]We\'ll give Him all the glory,\n[A]We\'ll give Him all the glo[E]ry,\n[D]We\'ll give [E]Him all the [F#m]glo[D]ry,\n[A]Christ [E]the [A]Lord.' },
    { id: 'c7226836', title: 'No One Like You', ccli: '7226836', key: '', bpm: '', time: '',
      notes: 'Sometimes posted as 7236836 - the correct number is 7226836.' }
  ];

  SP.SAMPLE_SET = {
    id: '2026-12-06_sun-am', date: '2026-12-06', svcId: 'sun-am', leader: 'Tim Gosden',
    theme: 'Advent 2 - Peace',
    items: [
      { songId: 'c7198480', key: 'A', notes: '', msg: '', section: 'main' },
      { songId: 'c7148068', key: 'G', notes: 'GROOVE', msg: '', section: 'main' },
      { songId: 'c5060834', key: 'A', notes: '', msg: '', section: 'main' },
      { songId: 'x-o-come-let-us-adore-him-tag', key: 'A', notes: '', msg: '', section: 'main' }
    ],
    band: [
      { role: 'Vox/WL', name: 'Tim G', extra: '' },
      { role: 'Supporting Vox', name: 'Martha', extra: '' },
      { role: 'Bass', name: 'Tom W', extra: '(first week!)' },
      { role: 'Keys', name: 'Tim P', extra: '' },
      { role: 'Drums', name: 'Phil', extra: '' }
    ],
    tech: 'All IEMs + Click',
    serviceNotes: '', soundNotes: '', cues: '', greeting: '', signoff: '',
    chartsLink: '', responseTBC: false, checklist: {}
  };

  // Starter templates in each leader's own style (taken from their posts in the chat)
  SP.STARTER_TEMPLATES = {
    'Josh South': {
      songLine: 'title-paren-ccli', bandLine: 'name-role',
      whatsapp: 'Hi everyone. The list for Sunday:\n\n{songs}\n{response}\n\nTeam:\n{band}\n\n{tech}\n\n{service_notes}\n\n{production}\n\n{charts_link}\n{call_time}'
    },
    'Charis Vineyard': {
      songLine: 'title-paren-ccli', numbered: true, bandLine: 'name-role',
      whatsapp: 'Songs for Sunday-\n\n{songs}\n{response}\n\n{production}\n\n{tech}\n\n{band}\n\n{service_notes}\n\n{charts_link}\n{call_time}\n\nThanks all'
    },
    'Pete McAllen': {
      songLine: 'title-key-ccli', bandLine: 'name-role',
      whatsapp: 'Hello everyone, here\'s Sunday\'s set list and band\n\n{songs}\n{response}\n\n{band}\n\n{tech}\n\n{service_notes}\n\n{production}\n\n{charts_link}\n{call_time}'
    }
  };

})(window.SP = window.SP || {});
