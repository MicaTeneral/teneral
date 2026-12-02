# Linux only. Adopt only this fixture's orphans; wait never signals a child.
use strict;
use warnings;
require 'syscall.ph';
syscall(&SYS_prctl, 36, 1, 0, 0, 0) == 0 or die "PR_SET_CHILD_SUBREAPER: $!";
my $fixture = fork();
defined $fixture or die "fork: $!";
if (!$fixture) { exec { $ARGV[0] } @ARGV or die "exec: $!"; }
my $status;
while ((my $pid = wait()) > 0) { $status = $? if $pid == $fixture; }
exit(defined $status && $status == 0 ? 0 : 1);
