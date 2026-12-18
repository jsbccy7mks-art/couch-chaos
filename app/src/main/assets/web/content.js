// Shared game content: avatars, silly drawing prompts, Act It Out words, emoji palette.
// Emoji are kept to older Unicode versions so they show up on older Android TVs.
(function () {
  var CC = (window.CC = window.CC || {});
  CC.VERSION = '0.1.0';

  CC.AVATARS = ['🦊', '🐼', '🐸', '🐙', '🦄', '🐯', '🐵', '🐧', '🐶', '🐱', '🐰', '🦁'];
  CC.COLORS = ['#ff4fa3', '#21d4fd', '#ffd23f', '#2ee59d', '#ff8a3d', '#8b5cf6', '#ff5c5c', '#a3e635'];

  CC.LEVELS = {
    l: { id: 'l', emoji: '🐣', name: 'Little one', hint: 'Still learning to read' },
    k: { id: 'k', emoji: '🧒', name: 'Big kid', hint: 'Reads and writes' },
    a: { id: 'a', emoji: '🧑', name: 'Grown-up', hint: 'Bring on the hard ones' }
  };

  // Drawing prompts for Telephone Doodle: [emoji hint, text]
  CC.PROMPTS = [
    ['🐶🚲', 'A dog riding a bicycle'],
    ['🐉🍰', 'A dragon eating a birthday cake'],
    ['👽🛒', 'An alien doing the weekly shop'],
    ['🐙🎸', 'An octopus playing the guitar'],
    ['🍰🚀', 'A cake flying a rocket'],
    ['🐧🏄', 'A penguin surfing a huge wave'],
    ['🦄🍕', 'A unicorn eating pizza'],
    ['🤖🏠', 'A robot tidying the living room'],
    ['🐸👑', 'A frog wearing a crown'],
    ['🦒🚿', 'A giraffe in the shower'],
    ['🐘🎶', 'An elephant dancing at a party'],
    ['🦈🎂', 'A shark at a birthday party'],
    ['🐱🚁', 'A cat flying a helicopter'],
    ['🐔🏊', 'A chicken swimming in a pool'],
    ['🌽⚽', 'Sweetcorn scoring a goal'],
    ['🐌🏰', 'A snail guarding a castle'],
    ['🐊🚽', 'A crocodile in the bathroom'],
    ['🐝🏂', 'A bee on a snowboard'],
    ['🍔🏃', 'A burger running away'],
    ['🐢🏁', 'A tortoise winning a race'],
    ['🦆🎩', 'A duck wearing a top hat'],
    ['⛄🏖️', 'A snowman on holiday at the beach'],
    ['🐻🎈', 'A bear holding far too many balloons'],
    ['🐵🚌', 'A monkey driving a bus'],
    ['🕷️🎁', 'A spider wrapping presents'],
    ['🐮🌙', 'A cow jumping over the moon'],
    ['🦁🛁', 'A lion having a bubble bath'],
    ['🐷✈️', 'A pig flying a plane'],
    ['🍌📞', 'A banana answering the phone'],
    ['🐙🍝', 'An octopus cooking spaghetti'],
    ['🦉📚', 'An owl reading a bedtime story'],
    ['🐰🥕', 'A rabbit running a carrot shop'],
    ['🐬🎤', 'A dolphin singing on stage'],
    ['🦋🚗', 'A butterfly driving a sports car'],
    ['🐼🏀', 'A panda playing basketball'],
    ['🍕🌊', 'A pizza surfing on the sea'],
    ['👻🍦', 'A ghost eating ice cream'],
    ['🐴🛴', 'A horse riding a scooter'],
    ['🦀🎹', 'A crab playing the piano'],
    ['🐻🍯', 'A bear stuck in a honey pot'],
    ['🌞😎', 'The sun wearing sunglasses'],
    ['🐕🚀', 'A dog landing on the moon'],
    ['🏰🍪', 'A castle made of biscuits'],
    ['🐞⚽', 'A ladybird playing football'],
    ['🦊🎻', 'A fox playing the violin'],
    ['🐟🚲', 'A fish riding a bicycle'],
    ['🎃🚗', 'A pumpkin driving a taxi'],
    ['🐨🌳', 'A koala stuck at the top of a tree'],
    ['🐧🍕', 'A penguin delivering pizzas'],
    ['🌈🐑', 'A sheep sliding down a rainbow'],
    ['🦆🚤', 'A duck driving a speedboat'],
    ['🐯🎂', 'A tiger blowing out birthday candles'],
    ['🤖🍳', 'A robot cooking breakfast'],
    ['🐸🌂', 'A frog with an umbrella in the rain'],
    ['🐘🛹', 'An elephant on a skateboard'],
    ['🍩🏔️', 'A giant doughnut on top of a mountain'],
    ['🦒🎩', 'A giraffe trying on a hat'],
    ['🐮🏍️', 'A cow riding a motorbike'],
    ['🐝🍯', 'A bee running a honey factory'],
    ['🐠🏠', 'A fish living in a house'],
    ['🦄🎪', 'A unicorn in the circus'],
    ['👑🐹', 'A hamster who is the king of the castle'],
    ['🚽🎸', 'A rock band playing in a bathroom'],
    ['🐒🍌', 'A monkey running a banana stall'],
    ['🐙🧦', 'An octopus choosing socks'],
    ['⛵🐳', 'A whale pulling a sailing boat'],
    ['🚂🐛', 'A caterpillar driving a train'],
    ['🐓⏰', 'A rooster stuck in traffic on the way to work'],
    ['🏠🌽', 'A house made of sweetcorn'],
    ['🐺🧣', 'A wolf knitting a scarf'],
    ['🎄🐕', 'A dog decorating a Christmas tree'],
    ['🐻⛺', 'A bear camping in the garden'],
    ['🦅🍟', 'An eagle stealing chips'],
    ['🐫🏖️', 'A camel at the seaside'],
    ['🐜🍉', 'An ant carrying a watermelon'],
    ['🐴🍔', 'A horse ordering a burger'],
    ['🎈🐷', 'A pig floating away on balloons'],
    ['🍎👓', 'An apple wearing glasses'],
    ['🌙🐺', 'A wolf having a sleepover'],
    ['🚿🐘', 'An elephant using a very small shower'],
    ['🦆🎹', 'A duck conducting an orchestra'],
    ['🐙⚽', 'An octopus goalkeeper'],
    ['🍪🐭', 'A mouse with a giant biscuit'],
    ['🚌🐢', 'A tortoise waiting for a bus'],
    ['🐉🎈', 'A dinosaur at a balloon shop'],
    ['🐕📺', 'A dog watching the telly'],
    ['🐱🍣', 'A cat running a sushi restaurant'],
    ['🐔🚀', 'A chicken launching into space'],
    ['🍉🏃', 'A watermelon doing a marathon'],
    ['🌵🎈', 'A cactus at a birthday party'],
    ['🐻🚂', 'A bear on a very long train ride'],
    ['👽🐶', 'An alien taking a dog for a walk'],
    ['🦈🦆', 'A shark making friends with a duck']
  ];

  // Act It Out words by level. [emoji, text]. Easy ones always carry an emoji so non-readers get a clue.
  CC.WORDS = {
    l: [
      ['🐘', 'An elephant'], ['🐵', 'A monkey'], ['🦁', 'A lion'], ['🐸', 'A frog'], ['🐔', 'A chicken'],
      ['🐧', 'A penguin'], ['🐍', 'A snake'], ['🐰', 'A rabbit'], ['🐶', 'A dog'], ['🐱', 'A cat'],
      ['🦒', 'A giraffe'], ['🐻', 'A bear'], ['🐢', 'A tortoise'], ['🐙', 'An octopus'], ['🦈', 'A shark'],
      ['🐝', 'A bee'], ['🦆', 'A duck'], ['🐴', 'A horse'], ['🦋', 'A butterfly'], ['🐷', 'A pig'],
      ['😴', 'Sleeping'], ['🚿', 'Having a shower'], ['😁', 'Brushing your teeth'], ['🍌', 'Eating a banana'],
      ['🚗', 'Driving a car'], ['🏊', 'Swimming'], ['💃', 'Dancing'], ['⚽', 'Kicking a ball'],
      ['😢', 'Crying'], ['😂', 'Laughing'], ['🎤', 'Singing'], ['🚲', 'Riding a bike'], ['🏃', 'Running'],
      ['🍦', 'Eating an ice cream'], ['🎂', 'Blowing out candles'], ['✈️', 'Flying like a plane'],
      ['👶', 'Rocking a baby'], ['🤖', 'A robot'], ['👻', 'A ghost'], ['🐛', 'A caterpillar'],
      ['🐊', 'A crocodile'], ['🐑', 'A sheep'], ['🐄', 'A cow'], ['🍕', 'Eating pizza'], ['🎈', 'Blowing up a balloon']
    ],
    k: [
      ['🎣', 'Fishing'], ['🎸', 'Playing the guitar'], ['🤳', 'Taking a selfie'], ['🏄', 'Surfing'],
      ['🎂', 'Baking a cake'], ['🚀', 'An astronaut on the moon'], ['🤠', 'A cowboy'], ['⛄', 'Building a snowman'],
      ['🎳', 'Bowling'], ['🎾', 'Playing tennis'], ['🎨', 'Painting a wall'], ['🥁', 'Playing the drums'],
      ['', 'Walking a dog that pulls'], ['', 'A superhero flying'], ['', 'A pirate looking for treasure'],
      ['', 'Mowing the lawn'], ['', 'Using a hula hoop'], ['', 'Vacuuming'], ['', 'A chef tossing a pancake'],
      ['', 'Washing a car'], ['', 'A dinosaur'], ['', 'A bear catching fish'], ['', 'Walking in deep snow'],
      ['', 'A snake charmer'], ['', 'Climbing a mountain'], ['', 'Brushing a horse'], ['', 'A scarecrow'],
      ['', 'Playing the trumpet'], ['', 'A very sleepy sloth'], ['', 'A magician'], ['', 'A dentist'],
      ['', 'A scuba diver'], ['', 'A lifeguard'], ['', 'Feeding the ducks'], ['', 'A karate expert'],
      ['', 'A baby learning to walk'], ['', 'Opening a very stiff jar'], ['', 'A sneaky ninja'],
      ['', 'A kangaroo'], ['', 'A bat hanging upside down']
    ],
    a: [
      ['', 'Putting together flat-pack furniture'], ['', 'Stuck in a lift with a stranger'],
      ['', 'Tangled in Christmas lights'], ['', 'Trying to parallel park'],
      ['', 'A chef whose souffle has collapsed'], ['', 'Reversing a caravan'], ['', 'Waiting for a very late bus'],
      ['', 'Forgetting why you walked into the room'], ['', 'Giving a speech at a wedding'],
      ['', 'Finding a spider in the bath'], ['', 'Walking a tightrope'], ['', 'Taking a penalty in a cup final'],
      ['', 'A waiter carrying far too many plates'], ['', 'Hanging wallpaper'], ['', 'Conducting an orchestra'],
      ['', 'A parent at school sports day'], ['', 'Folding a fitted sheet'], ['', 'Carrying all the shopping in one trip'],
      ['', 'Trying to get a toddler into a car seat'], ['', 'Sitting on a very tiny chair'],
      ['', 'A tourist who is completely lost'], ['', 'Eating a really hot curry'],
      ['', 'A news reporter in a hurricane'], ['', 'Pretending to enjoy a boring party'],
      ['', 'Rowing a boat in the rain'], ['', 'Doing a very bad impression of a chicken'],
      ['', 'Trying to take a perfect family photo'], ['', 'Trying to find the end of the sticky tape'],
      ['', 'A cat burglar'], ['', 'A karaoke star who forgot the words'], ['', 'Chasing a hat in the wind'],
      ['', 'Stirring a giant cauldron'], ['', 'Pushing a broken-down car uphill'],
      ['', 'Wrestling a duvet into its cover'], ['', 'An astronaut who dropped a spanner'],
      ['', 'Cleaning up after a puppy'], ['', 'A very polite sumo wrestler'],
      ['', 'Trying not to laugh in a library'], ['', 'An orchestra drummer who is late'],
      ['', 'A disco dancer in slow motion']
    ]
  };

  // Emoji palette for little ones who cannot type yet
  CC.EMOJI = [
    '🐶', '🐱', '🐭', '🐰', '🦊', '🐻', '🐼', '🐯', '🦁', '🐮', '🐷', '🐸',
    '🐵', '🐔', '🐧', '🐦', '🦆', '🦉', '🐝', '🦋', '🐌', '🐙', '🐠', '🦈',
    '🐢', '🐍', '🐘', '🦒', '🐴', '🦄', '🐉', '🐊', '🍎', '🍌', '🍕', '🍔',
    '🍦', '🍰', '🚗', '🚌', '🚲', '✈️', '🚀', '⛵', '🏠', '🌳', '🌞', '🌙',
    '⭐', '🌈', '⚽', '🎈', '🎸', '👑', '👻', '🤖', '👽', '😀', '😴', '😱'
  ];

  CC.shuffle = function (arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  };

  // Light-touch filter so a typed guess never puts rude words on the family TV.
  // Matches whole words only, so "cockatoo" or "Scunthorpe" are fine.
  var BAD_RE = new RegExp('^(fuck|shit|cunt|bitch|bastard|wank|twat|piss|dick|cock|arse|bollock|slag|whore|nigger|nigga|fag)(s|es|ed|ing|er|ers|y|head|face)?$');
  CC.clean = function (s) {
    s = String(s == null ? '' : s).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
    var words = s.toLowerCase().split(/[^a-z0-9@$!]+/);
    for (var i = 0; i < words.length; i++) {
      var w = words[i].replace(/@/g, 'a').replace(/[$5]/g, 's').replace(/[1!]/g, 'i').replace(/0/g, 'o').replace(/3/g, 'e').replace(/4/g, 'a').replace(/7/g, 't');
      if (BAD_RE.test(w)) return '🙈';
    }
    return s;
  };
})();
