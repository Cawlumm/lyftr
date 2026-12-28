// @bacons/xcode writes the lock screen card's target into the Xcode project at build time. The root
// package.json overrides the XML reader under its plist package, so its reads and writes are held here.
const xcode = require.resolve('@bacons/xcode')
const inTool = (name: string) => require(require.resolve(name, { paths: [xcode] }))

const PROJECT = `// !$*UTF8*$!
{
	archiveVersion = 1;
	classes = {
	};
	objectVersion = 46;
	objects = {
		13B07F961A680F5B00A75B9A /* PBXBuildFile */ = {
			isa = PBXBuildFile;
			fileRef = 13B07FB01A68108700A75B9A;
		};
	};
	rootObject = 83CBB9F71A601CBA00E9B192;
}
`

it('reads and writes a plist, with the patched XML reader', () => {
  const plist = inTool('@expo/plist').default
  const info = { NSSupportsLiveActivities: true, CFBundleName: 'Lyftr & <card>', groups: ['group.a'], count: 3 }
  expect(plist.parse(plist.build(info))).toEqual(info)
  const reader = require.resolve('@xmldom/xmldom/package.json', { paths: [require.resolve('@expo/plist', { paths: [xcode] })] })
  expect(require(reader).version).not.toMatch(/^0\.7\./)
})

it('reads and writes a project file and a workspace', () => {
  const json = inTool('@bacons/xcode/json')
  const project = json.parse(PROJECT)
  expect(json.parse(json.build(project))).toEqual(project)
  const workspace = inTool('@bacons/xcode/workspace')
  const read = workspace.parse('<?xml version="1.0" encoding="UTF-8"?><Workspace version="1.0"><FileRef location="group:Lyftr.xcodeproj"></FileRef></Workspace>')
  expect(workspace.parse(workspace.build(read))).toEqual(read)
  expect(JSON.stringify(read)).toContain('group:Lyftr.xcodeproj')
})
