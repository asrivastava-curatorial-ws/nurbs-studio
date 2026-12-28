Changes to packages
===================

`@margoengine__brep@1.0.1.patch` changes the Parasolid reader of `@margoengine/brep` (Apache
License 2.0) in two ways:

- **Fields of the program that wrote the file.** Where a file has them, every kind of node ends
  with them, not only those on a list.
- **Newer versions.** A file says which version of Parasolid's list of fields it follows. Most
  files bring the list with them; those that do not are read by the lists for versions 19 to 35,
  taken from files that do.

pnpm puts the change in when the packages are installed.
